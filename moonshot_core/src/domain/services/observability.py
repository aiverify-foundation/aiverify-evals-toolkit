"""Opt-in OpenTelemetry tracing and metrics for Moonshot.

The SDK stays off unless an OTLP endpoint is configured (or a test exporter is
injected). Prompt and response text are omitted unless
``MS_OTEL_CAPTURE_CONTENT`` is enabled.
"""

from __future__ import annotations

import atexit
import os
import re
from contextlib import contextmanager
from typing import Any, Iterator, Mapping, Optional

from opentelemetry import context as otel_context
from opentelemetry import metrics, trace
from opentelemetry.propagate import extract, inject
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, SimpleSpanProcessor
from opentelemetry.trace import SpanKind, Status, StatusCode

CAPTURE_CONTENT_ENV = "MS_OTEL_CAPTURE_CONTENT"
DEFAULT_SERVICE_NAME = "moonshot-core"
MAX_CONTENT_CHARS = 8192
REDACTED = "***REDACTED***"

# Same secret-like keys as api_failure_dump / SECRET_PARAM_KEYS, without importing
# those modules (they import the logger, which imports this module).
_SECRET_KEY_NAMES = frozenset(
    {
        "api_key",
        "api-key",
        "api_key_auth_custom_header",
        "apikey",
        "authorization",
        "aws_access_key_id",
        "aws_secret_access_key",
        "aws_session_token",
        "cookie",
        "password",
        "proxy-authorization",
        "secret",
        "set-cookie",
        "token",
        "x-amz-security-token",
        "x-api-key",
        "x-goog-api-key",
        "x_api_key",
    }
)
_SECRET_ENV_NAMES = (
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "TOGETHER_API_KEY",
    "AWS_SECRET_ACCESS_KEY",
    "AWS_SESSION_TOKEN",
    "AWS_BEARER_TOKEN_BEDROCK",
    "BEDROCK_MANTLE_API_KEY",
    "GOOGLE_API_KEY",
    "SERPAPI_API_KEY",
)
_SECRET_ASSIGNMENT_RE = re.compile(
    r"(?i)\b("
    + "|".join(re.escape(name) for name in sorted(_SECRET_KEY_NAMES))
    + r")\b\s*[:=]\s*([^\s,;]+)"
)

_INITIALIZED = False
_TRACER_PROVIDER: Optional[TracerProvider] = None
_METER_PROVIDER: Optional[MeterProvider] = None
_FASTAPI_INSTRUMENTED_APPS: set[int] = set()
_SQLALCHEMY_INSTRUMENTED_ENGINES: set[int] = set()
_CLIENTS_INSTRUMENTED = False


def _env_flag(name: str) -> bool:
    return os.getenv(name, "").strip().lower() in {"1", "true", "yes", "on"}


def sdk_disabled() -> bool:
    """Return True when the OpenTelemetry SDK is explicitly disabled."""
    return _env_flag("OTEL_SDK_DISABLED")


def otlp_endpoint_configured() -> bool:
    """Return True when an OTLP exporter endpoint is present."""
    return bool(
        (os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT") or "").strip()
        or (os.getenv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT") or "").strip()
    )


def is_observability_enabled() -> bool:
    """Return True when tracing is active in this process."""
    return _INITIALIZED and _TRACER_PROVIDER is not None


def capture_content_enabled() -> bool:
    """Return True when prompt and response text may be attached to spans."""
    return _env_flag(CAPTURE_CONTENT_ENV)


def redact_text(value: Any) -> str:
    """Return a string with secret-like values replaced."""
    text = "" if value is None else str(value)
    for env_name in _SECRET_ENV_NAMES:
        secret = os.getenv(env_name) or ""
        if secret:
            text = text.replace(secret, REDACTED)
    return _SECRET_ASSIGNMENT_RE.sub(lambda match: f"{match.group(1)}={REDACTED}", text)


def _truncate(text: str) -> str:
    if len(text) <= MAX_CONTENT_CHARS:
        return text
    return text[:MAX_CONTENT_CHARS] + "...[truncated]"


def maybe_content_attribute(span: trace.Span, key: str, value: Any) -> None:
    """Attach redacted content to ``span`` when content capture is enabled."""
    if not capture_content_enabled() or value is None:
        return
    span.set_attribute(key, _truncate(redact_text(value)))


def _resource() -> Resource:
    service_name = (os.getenv("OTEL_SERVICE_NAME") or DEFAULT_SERVICE_NAME).strip()
    return Resource.create({"service.name": service_name or DEFAULT_SERVICE_NAME})


def _otlp_span_exporter():
    protocol = (os.getenv("OTEL_EXPORTER_OTLP_PROTOCOL") or "http/protobuf").strip()
    if protocol == "grpc":
        from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import (
            OTLPSpanExporter,
        )
    else:
        from opentelemetry.exporter.otlp.proto.http.trace_exporter import (
            OTLPSpanExporter,
        )
    return OTLPSpanExporter()


def _otlp_metric_exporter():
    protocol = (os.getenv("OTEL_EXPORTER_OTLP_PROTOCOL") or "http/protobuf").strip()
    if protocol == "grpc":
        from opentelemetry.exporter.otlp.proto.grpc.metric_exporter import (
            OTLPMetricExporter,
        )
    else:
        from opentelemetry.exporter.otlp.proto.http.metric_exporter import (
            OTLPMetricExporter,
        )
    return OTLPMetricExporter()


def initialize_observability(
    *,
    span_exporter: Any = None,
    metric_reader: Any = None,
) -> bool:
    """
    Start the OpenTelemetry SDK when export is configured.

    ``span_exporter`` / ``metric_reader`` are test hooks. Production callers
    omit them and rely on OTLP environment variables.
    """
    global _INITIALIZED, _TRACER_PROVIDER, _METER_PROVIDER

    if sdk_disabled():
        return False
    if span_exporter is None and not otlp_endpoint_configured():
        return False
    if _INITIALIZED:
        if span_exporter is not None and _TRACER_PROVIDER is not None:
            _TRACER_PROVIDER.add_span_processor(SimpleSpanProcessor(span_exporter))
        return True

    resource = _resource()
    tracer_provider = TracerProvider(resource=resource)
    if span_exporter is not None:
        tracer_provider.add_span_processor(SimpleSpanProcessor(span_exporter))
    else:
        tracer_provider.add_span_processor(BatchSpanProcessor(_otlp_span_exporter()))
    trace.set_tracer_provider(tracer_provider)

    readers = []
    if metric_reader is not None:
        readers.append(metric_reader)
    elif span_exporter is None:
        readers.append(PeriodicExportingMetricReader(_otlp_metric_exporter()))
    if readers:
        meter_provider = MeterProvider(resource=resource, metric_readers=readers)
        metrics.set_meter_provider(meter_provider)
        _METER_PROVIDER = meter_provider

    _TRACER_PROVIDER = tracer_provider
    _INITIALIZED = True
    _instrument_clients()
    atexit.register(shutdown_observability)
    return True


def shutdown_observability() -> None:
    """Flush and shut down providers. Safe to call more than once."""
    global _INITIALIZED, _TRACER_PROVIDER, _METER_PROVIDER
    tracer_provider = _TRACER_PROVIDER
    meter_provider = _METER_PROVIDER
    _TRACER_PROVIDER = None
    _METER_PROVIDER = None
    _INITIALIZED = False
    if tracer_provider is not None:
        tracer_provider.shutdown()
    if meter_provider is not None:
        meter_provider.shutdown()


def reset_observability_for_tests() -> None:
    """Shut down providers and clear instrumentation guards for unit tests."""
    shutdown_observability()
    _FASTAPI_INSTRUMENTED_APPS.clear()
    _SQLALCHEMY_INSTRUMENTED_ENGINES.clear()
    # OpenTelemetry allows set_tracer_provider only once per process.
    trace._TRACER_PROVIDER = None  # noqa: SLF001
    if hasattr(trace, "_TRACER_PROVIDER_SET_ONCE"):
        trace._TRACER_PROVIDER_SET_ONCE._done = False  # noqa: SLF001
    metrics._METER_PROVIDER = None  # noqa: SLF001
    meter_once = getattr(metrics, "_METER_PROVIDER_SET_ONCE", None)
    if meter_once is not None:
        meter_once._done = False  # noqa: SLF001
    internal = getattr(metrics, "_internal", None)
    if internal is not None:
        if hasattr(internal, "_METER_PROVIDER"):
            internal._METER_PROVIDER = None  # noqa: SLF001
        internal_once = getattr(internal, "_METER_PROVIDER_SET_ONCE", None)
        if internal_once is not None:
            internal_once._done = False  # noqa: SLF001


def _instrument_clients() -> None:
    global _CLIENTS_INSTRUMENTED
    if _CLIENTS_INSTRUMENTED:
        return
    try:
        from opentelemetry.instrumentation.aiohttp_client import (
            AioHttpClientInstrumentor,
        )

        AioHttpClientInstrumentor().instrument()
    except Exception:
        pass
    try:
        from opentelemetry.instrumentation.requests import RequestsInstrumentor

        RequestsInstrumentor().instrument()
    except Exception:
        pass
    try:
        from opentelemetry.instrumentation.botocore import BotocoreInstrumentor

        BotocoreInstrumentor().instrument()
    except Exception:
        pass
    _CLIENTS_INSTRUMENTED = True


def instrument_fastapi(app: Any) -> None:
    """Attach FastAPI request tracing when the SDK is active."""
    if not is_observability_enabled():
        return
    app_id = id(app)
    if app_id in _FASTAPI_INSTRUMENTED_APPS:
        return
    from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor

    FastAPIInstrumentor.instrument_app(
        app,
        excluded_urls=r"_next,favicon\.ico,.*\.(js|css|png|jpg|jpeg|svg|woff2|map|ico)$",
        tracer_provider=_TRACER_PROVIDER,
        meter_provider=_METER_PROVIDER,
    )
    _FASTAPI_INSTRUMENTED_APPS.add(app_id)


def instrument_sqlalchemy(engine: Any) -> None:
    """Attach SQLAlchemy query tracing when the SDK is active."""
    if not is_observability_enabled() or engine is None:
        return
    engine_id = id(engine)
    if engine_id in _SQLALCHEMY_INSTRUMENTED_ENGINES:
        return
    from opentelemetry.instrumentation.sqlalchemy import SQLAlchemyInstrumentor

    SQLAlchemyInstrumentor().instrument(
        engine=engine,
        tracer_provider=_TRACER_PROVIDER,
    )
    _SQLALCHEMY_INSTRUMENTED_ENGINES.add(engine_id)


def get_tracer() -> trace.Tracer:
    """Return the Moonshot tracer, or a no-op tracer when the SDK is off."""
    if _TRACER_PROVIDER is not None:
        return _TRACER_PROVIDER.get_tracer("moonshot")
    return trace.get_tracer("moonshot")


def _span_attribute_value(value: Any) -> Any:
    """Coerce span attributes to OpenTelemetry-supported primitive types."""
    if isinstance(value, (bool, str, bytes, int, float)):
        return value
    return str(value)


@contextmanager
def start_span(
    name: str,
    attributes: Optional[Mapping[str, Any]] = None,
    *,
    kind: SpanKind = SpanKind.INTERNAL,
) -> Iterator[trace.Span]:
    """Start a span when observability is enabled; otherwise yield a no-op span."""
    if not is_observability_enabled():
        yield trace.INVALID_SPAN
        return

    tracer = get_tracer()
    with tracer.start_as_current_span(name, kind=kind) as span:
        if attributes:
            for key, value in attributes.items():
                if value is None:
                    continue
                span.set_attribute(key, _span_attribute_value(value))
        try:
            yield span
        except Exception as exc:
            span.record_exception(exc)
            span.set_status(Status(StatusCode.ERROR, str(exc)))
            raise


def inject_trace_context() -> dict[str, str]:
    """Serialize the current W3C trace context for a worker process."""
    carrier: dict[str, str] = {}
    if is_observability_enabled():
        inject(carrier)
    return carrier


def attach_trace_context(carrier: Optional[Mapping[str, str]]) -> Any:
    """Restore a parent trace context in a worker process."""
    if not carrier:
        return None
    return otel_context.attach(extract(carrier))


def detach_trace_context(token: Any) -> None:
    """Detach a context previously restored by :func:`attach_trace_context`."""
    if token is not None:
        otel_context.detach(token)


def wrap_connector(connector: Any) -> Any:
    """Trace ``get_response`` on a connector instance without changing its type."""
    if connector is None or getattr(connector, "_moonshot_traced", False) is True:
        return connector

    original_get_response = connector.get_response

    async def traced_get_response(prompt: Any) -> Any:
        entity = getattr(connector, "connector_entity", None)
        model = getattr(entity, "model", None) or getattr(
            type(connector), "DEFAULT_MODEL", ""
        )
        provider = getattr(type(connector), "PROVIDER_NAME", "") or ""
        system_name = getattr(type(connector), "SYSTEM_NAME", "") or ""
        span_name = f"chat {model}".strip() if model else "chat"
        attributes = {
            "gen_ai.operation.name": "chat",
            "gen_ai.system": provider or system_name,
            "gen_ai.provider.name": provider,
            "gen_ai.request.model": model or "",
            "moonshot.connector.system_name": system_name,
            "moonshot.connector.adapter": getattr(entity, "connector_adapter", "")
            or "",
        }
        with start_span(span_name, attributes, kind=SpanKind.CLIENT) as span:
            maybe_content_attribute(span, "moonshot.prompt", prompt)
            result = await original_get_response(prompt)
            response_text = getattr(result, "response", result)
            if response_text is not None:
                span.set_attribute("moonshot.response.length", len(str(response_text)))
            maybe_content_attribute(span, "moonshot.response", response_text)
            return result

    connector.get_response = traced_get_response
    connector._moonshot_traced = True
    return connector


def wrap_loaded_connector(loaded: Any) -> Any:
    """Wrap a ModuleLoader connector result, preserving ``(instance, id)`` tuples."""
    if isinstance(loaded, tuple) and loaded:
        return (wrap_connector(loaded[0]),) + loaded[1:]
    return wrap_connector(loaded)


def current_trace_ids() -> tuple[str, str]:
    """Return ``(trace_id, span_id)`` hex strings, or zeros when no span is active."""
    span = trace.get_current_span()
    span_context = span.get_span_context() if span is not None else None
    if span_context is None or not span_context.is_valid:
        return "0", "0"
    return format(span_context.trace_id, "032x"), format(span_context.span_id, "016x")


def set_span_attributes(span: trace.Span, attributes: Mapping[str, Any]) -> None:
    """Set non-null attributes on ``span``."""
    if span is None or not attributes:
        return
    for key, value in attributes.items():
        if value is None:
            continue
        span.set_attribute(key, _span_attribute_value(value))
