"""Tests for opt-in OpenTelemetry tracing."""

from __future__ import annotations

import os
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from opentelemetry.sdk.metrics.export import InMemoryMetricReader
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from adapters.prompt_processor.asyncio_prompt_processor_adapter import (
    AsyncioPromptProcessor,
)
from application.services.benchmark_execution_service import _run_bundle_in_process
from domain.entities.connector_entity import ConnectorEntity
from domain.entities.connector_response_entity import ConnectorResponseEntity
from domain.entities.prompt_entity import PromptEntity
from domain.services.observability import (
    attach_trace_context,
    capture_content_enabled,
    detach_trace_context,
    initialize_observability,
    inject_trace_context,
    instrument_fastapi,
    is_observability_enabled,
    redact_text,
    reset_observability_for_tests,
    start_span,
    wrap_connector,
)


@pytest.fixture
def otel_exporter(monkeypatch):
    monkeypatch.delenv("OTEL_SDK_DISABLED", raising=False)
    monkeypatch.delenv("OTEL_EXPORTER_OTLP_ENDPOINT", raising=False)
    monkeypatch.delenv("MS_OTEL_CAPTURE_CONTENT", raising=False)
    reset_observability_for_tests()
    exporter = InMemorySpanExporter()
    initialize_observability(
        span_exporter=exporter,
        metric_reader=InMemoryMetricReader(),
    )
    yield exporter
    reset_observability_for_tests()


def test_sdk_stays_off_without_otlp_endpoint(monkeypatch):
    monkeypatch.delenv("OTEL_EXPORTER_OTLP_ENDPOINT", raising=False)
    monkeypatch.delenv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", raising=False)
    reset_observability_for_tests()

    assert initialize_observability() is False
    assert is_observability_enabled() is False


def test_sdk_stays_off_when_explicitly_disabled(monkeypatch):
    monkeypatch.setenv("OTEL_SDK_DISABLED", "true")
    monkeypatch.setenv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://localhost:4318")
    reset_observability_for_tests()

    assert initialize_observability() is False
    assert is_observability_enabled() is False


def test_fastapi_request_creates_http_span(otel_exporter):
    app = FastAPI()

    @app.get("/api/ping")
    def ping():
        return {"ok": True}

    instrument_fastapi(app)
    response = TestClient(app).get("/api/ping")

    assert response.status_code == 200
    span_names = [span.name for span in otel_exporter.get_finished_spans()]
    assert any("/api/ping" in name for name in span_names)


@pytest.mark.asyncio
async def test_prompt_processing_creates_nested_harness_spans(otel_exporter):
    processor = AsyncioPromptProcessor()
    prompt = PromptEntity(index=0, prompt="Hello", target="Hi")
    connector = MagicMock()
    connector.get_response = AsyncMock(
        return_value=ConnectorResponseEntity(response="Hi")
    )
    wrap_connector(connector)
    metric = MagicMock()
    metric.get_individual_result = AsyncMock(return_value={"score": 1.0})

    await processor.process_single_prompt(prompt, connector, metric)

    names = [span.name for span in otel_exporter.get_finished_spans()]
    assert "harness.prompt" in names
    assert "harness.metric" in names
    assert any(name == "chat" or name.startswith("chat ") for name in names)


@pytest.mark.asyncio
async def test_prompt_and_response_omitted_by_default(otel_exporter):
    connector = MagicMock()
    connector.connector_entity = ConnectorEntity(
        connector_adapter="openai",
        model="gpt-test",
    )
    connector.get_response = AsyncMock(
        return_value=ConnectorResponseEntity(response="secret-answer")
    )
    wrap_connector(connector)

    await connector.get_response("secret-prompt")

    spans = otel_exporter.get_finished_spans()
    chat_span = next(span for span in spans if span.name.startswith("chat"))
    attributes = dict(chat_span.attributes or {})
    assert "moonshot.prompt" not in attributes
    assert "moonshot.response" not in attributes
    assert attributes["moonshot.response.length"] == len("secret-answer")
    assert capture_content_enabled() is False


@pytest.mark.asyncio
async def test_prompt_and_response_captured_when_flag_on(otel_exporter, monkeypatch):
    monkeypatch.setenv("MS_OTEL_CAPTURE_CONTENT", "true")
    connector = MagicMock()
    connector.connector_entity = ConnectorEntity(
        connector_adapter="openai",
        model="gpt-test",
    )
    connector.get_response = AsyncMock(
        return_value=ConnectorResponseEntity(response="visible-answer")
    )
    wrap_connector(connector)

    await connector.get_response("visible-prompt")

    chat_span = next(
        span
        for span in otel_exporter.get_finished_spans()
        if span.name.startswith("chat")
    )
    attributes = dict(chat_span.attributes or {})
    assert attributes["moonshot.prompt"] == "visible-prompt"
    assert attributes["moonshot.response"] == "visible-answer"


def test_secret_values_are_redacted_from_captured_text(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-live-secret")
    redacted = redact_text("token sk-live-secret api_key=abcd")
    assert "sk-live-secret" not in redacted
    assert "abcd" not in redacted
    assert "***REDACTED***" in redacted


@pytest.mark.asyncio
async def test_captured_span_content_redacts_secrets(otel_exporter, monkeypatch):
    monkeypatch.setenv("MS_OTEL_CAPTURE_CONTENT", "true")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-live-secret")
    connector = MagicMock()
    connector.connector_entity = ConnectorEntity(
        connector_adapter="openai",
        model="gpt-test",
    )
    connector.get_response = AsyncMock(
        return_value=ConnectorResponseEntity(response="answer api_key=abcd")
    )
    wrap_connector(connector)

    await connector.get_response("prompt sk-live-secret")

    chat_span = next(
        span
        for span in otel_exporter.get_finished_spans()
        if span.name.startswith("chat")
    )
    attributes = dict(chat_span.attributes or {})
    captured = (
        f"{attributes.get('moonshot.prompt', '')} "
        f"{attributes.get('moonshot.response', '')}"
    )
    assert "sk-live-secret" not in captured
    assert "abcd" not in captured
    assert "***REDACTED***" in captured


def test_worker_context_restore_keeps_parent_trace_id(otel_exporter):
    with start_span("benchmark.run") as parent:
        carrier = inject_trace_context()
        parent_trace_id = parent.get_span_context().trace_id

    token = attach_trace_context(carrier)
    try:
        with start_span("benchmark.bundle") as child:
            assert child.get_span_context().trace_id == parent_trace_id
    finally:
        detach_trace_context(token)

    bundle_span = next(
        span
        for span in otel_exporter.get_finished_spans()
        if span.name == "benchmark.bundle"
    )
    assert bundle_span.context.trace_id == parent_trace_id
    assert bundle_span.parent is not None
    assert bundle_span.parent.trace_id == parent_trace_id


def test_run_bundle_in_process_accepts_trace_carrier(monkeypatch):
    called = {}

    class _FakeService:
        def execute_bundle(self, *args, **kwargs):
            called["ok"] = True

    monkeypatch.setattr(
        "application.services.benchmark_execution_service.BenchmarkExecutionService",
        _FakeService,
    )
    monkeypatch.setattr(
        "application.services.benchmark_execution_service.set_skip_alembic_upgrade",
        lambda value: None,
    )

    _run_bundle_in_process(
        "bundle",
        1,
        True,
        None,
        None,
        None,
        None,
        None,
        trace_carrier={"traceparent": "00-" + ("a" * 32) + "-" + ("b" * 16) + "-01"},
    )

    assert called["ok"] is True
    assert os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT") in (None, "")
