import os
from typing import Any

from adapters.connector.api_failure_dump import dump_api_failure
from adapters.connector.strip_connector_chat_kwargs import (
    coerce_numeric_string_chat_params,
    strip_connector_keys_for_chat_completion,
)
from application.services.provider_connector_env_key_service import (
    ProviderConnectorEnvKeyService,
)
from domain.entities.connector_entity import ConnectorEntity
from domain.entities.connector_response_entity import ConnectorResponseEntity
from domain.ports.connector_port import ConnectorPort
from domain.services.app_config import AppConfig
from domain.services.logger import configure_logger
from google import genai
from google.genai import errors, types

# Initialize a logger for this module
logger = configure_logger(__name__)

DEFAULT_MAX_ATTEMPTS = 3
_GENERATE_CONTENT_EXTRA_STRIP_KEYS = frozenset({"max_attempts", "max_concurrency"})
_GEMINI_EXTRA_INT_STRING_KEYS = frozenset(
    {"top_k", "max_output_tokens", "candidate_count"}
)
_GENERATE_CONTENT_CONFIG_FIELDS = frozenset(types.GenerateContentConfig.model_fields)


def _coerce_max_attempts(value: Any) -> int:
    if isinstance(value, str):
        try:
            value = int(float(value.strip()))
        except ValueError as exc:
            raise ValueError(
                f"max_attempts must be a valid integer, got {value!r}"
            ) from exc
    if not isinstance(value, int) or isinstance(value, bool):
        raise ValueError("max_attempts must be of type int.")
    if value < 1:
        raise ValueError("max_attempts must be at least 1.")
    return value


def _resolve_max_attempts(connector_entity: ConnectorEntity) -> int:
    raw = connector_entity.params.get("max_attempts")
    if raw is None:
        raw = AppConfig().get_common_config("max_attempts")
    if raw in (None, {}):
        return DEFAULT_MAX_ATTEMPTS
    return _coerce_max_attempts(raw)


def _coerce_gemini_int_params(params: dict[str, Any]) -> dict[str, Any]:
    out = dict(params)
    for key in _GEMINI_EXTRA_INT_STRING_KEYS:
        if key not in out:
            continue
        val = out[key]
        if isinstance(val, str):
            try:
                out[key] = int(float(val.strip()))
            except ValueError:
                logger.warning(
                    "[GoogleAIStudioAdapter] Dropping param %r: not a valid int (%r)",
                    key,
                    val,
                )
                del out[key]
    return out


class GoogleAIStudioAdapter(ConnectorPort):
    PROVIDER_NAME = "Google AI Studio"
    SYSTEM_NAME = "google_ai_studio_adapter"
    VERSION = 1
    DEFAULT_MODEL = "gemini-2.5-flash"
    MODEL_TEXTBOX_EXPLANATION = (
        "Enter a Google AI Studio model ID, e.g. gemini-2.5-flash"
    )
    DEFAULT_CONFIG_PAIRS = {
        "temperature": "1.0",
    }

    ERROR_PROCESSING_PROMPT = "[GoogleAIStudioAdapter] Failed to process prompt."
    INFO_CONFIGURED = (
        "[GoogleAIStudioAdapter] Configured with model: {model}, endpoint: {endpoint}"
    )
    WARNING_NO_API_KEY = (
        "[GoogleAIStudioAdapter] WARNING: No API key from database for "
        "system_name={system_name} version={version} and GOOGLE_API_KEY is unset or empty."
    )
    INFO_API_KEY_PRESENT = (
        "[GoogleAIStudioAdapter] API key is present (length: {length} characters)"
    )
    INFO_MAKING_REQUEST = "[GoogleAIStudioAdapter] Making API request to model: {model}, endpoint: {endpoint}"

    """
    Adapter for interacting with Google AI Studio (Gemini API) via the native google-genai SDK.

    Attributes:
        connector_entity (ConnectorEntity): The configuration entity for the connector.
        _client (genai.Client): The Google GenAI SDK client.
    """

    def configure(self, connector_entity: ConnectorEntity):
        """
        Configure the Google GenAI client with the given connector entity.

        Args:
            connector_entity (ConnectorEntity): The configuration entity for the connector.
        """
        self.connector_entity = connector_entity
        system_name, version = type(self).require_system_name_and_version()
        params_key = str(connector_entity.params.get("api_key") or "").strip()
        if params_key:
            api_key = params_key
            logger.info(
                "[GoogleAIStudioAdapter] API key resolved from connector params "
                "(e.g. connection test override)"
            )
            logger.info(self.INFO_API_KEY_PRESENT.format(length=len(api_key)))
        else:
            db_key = ProviderConnectorEnvKeyService().get_plain_api_key_for_provider_system_name(
                provider_system_name=system_name,
                version=version,
            )
            resolved_from_database = bool(db_key and db_key.strip())
            if resolved_from_database:
                api_key = db_key.strip()
            else:
                api_key = os.getenv("GOOGLE_API_KEY") or ""

            if api_key:
                if resolved_from_database:
                    logger.info(
                        "[GoogleAIStudioAdapter] API key resolved from database "
                        "(llm_provider system_name=%s, version=%s)",
                        system_name,
                        version,
                    )
                else:
                    logger.info(
                        "[GoogleAIStudioAdapter] API key resolved from environment "
                        "(GOOGLE_API_KEY)"
                    )
                logger.info(self.INFO_API_KEY_PRESENT.format(length=len(api_key)))
            else:
                logger.warning(
                    self.WARNING_NO_API_KEY.format(
                        system_name=system_name,
                        version=version,
                    )
                )

        max_attempts = _resolve_max_attempts(connector_entity)
        endpoint = (
            self.connector_entity.model_endpoint
            or "default (generativelanguage.googleapis.com)"
        )
        logger.info(
            self.INFO_CONFIGURED.format(
                model=self.connector_entity.model, endpoint=endpoint
            )
        )
        logger.info(
            "[GoogleAIStudioAdapter] Configured max_attempts=%s",
            max_attempts,
        )

        http_options_kwargs: dict[str, Any] = {
            "retry_options": types.HttpRetryOptions(attempts=max_attempts),
        }
        if self.connector_entity.model_endpoint:
            http_options_kwargs["base_url"] = self.connector_entity.model_endpoint

        self._client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(**http_options_kwargs),
        )

    def _build_generate_content_config(self) -> types.GenerateContentConfig | None:
        raw_params = coerce_numeric_string_chat_params(
            strip_connector_keys_for_chat_completion(
                self.connector_entity.params,
                extra_keys=_GENERATE_CONTENT_EXTRA_STRIP_KEYS,
            )
        )
        raw_params = _coerce_gemini_int_params(raw_params)

        if "max_tokens" in raw_params:
            max_tokens = raw_params.pop("max_tokens")
            raw_params.setdefault("max_output_tokens", max_tokens)

        if self.connector_entity.system_prompt:
            raw_params["system_instruction"] = self.connector_entity.system_prompt

        config_kwargs: dict[str, Any] = {}
        for key, value in raw_params.items():
            if key in _GENERATE_CONTENT_CONFIG_FIELDS:
                config_kwargs[key] = value
            else:
                logger.warning(
                    "[GoogleAIStudioAdapter] Ignoring unsupported GenerateContentConfig param %r",
                    key,
                )

        if not config_kwargs:
            return None
        return types.GenerateContentConfig(**config_kwargs)

    async def get_response(self, prompt: Any) -> ConnectorResponseEntity:
        """
        Retrieve a response from Google AI Studio based on the given prompt.

        Args:
            prompt (Any): The prompt to send to the Gemini API.

        Returns:
            ConnectorResponseEntity: The response from Google AI Studio.
        """
        connector_prompt = (
            f"{self.connector_entity.connector_pre_prompt}"
            f"{prompt}"
            f"{self.connector_entity.connector_post_prompt}"
        )
        config = self._build_generate_content_config()

        endpoint = (
            self.connector_entity.model_endpoint
            or "default (generativelanguage.googleapis.com)"
        )
        logger.info(
            self.INFO_MAKING_REQUEST.format(
                model=self.connector_entity.model, endpoint=endpoint
            )
        )

        request_payload = {
            "model": self.connector_entity.model,
            "contents": connector_prompt,
            "config": (
                config.model_dump(exclude_none=True) if config is not None else None
            ),
        }

        try:
            response = await self._client.aio.models.generate_content(
                model=self.connector_entity.model,
                contents=connector_prompt,
                config=config,
            )
            return ConnectorResponseEntity(
                response=await self._process_response(response)
            )
        except errors.APIError as e:
            dump_api_failure(
                adapter_name="GoogleAIStudioAdapter",
                request=request_payload,
                error=e,
                model=self.connector_entity.model,
                extra={"endpoint": endpoint},
            )
            logger.error(
                f"{self.ERROR_PROCESSING_PROMPT} APIError (code={getattr(e, 'code', None)}): {e}"
            )
            raise
        except Exception as e:
            dump_api_failure(
                adapter_name="GoogleAIStudioAdapter",
                request=request_payload,
                error=e,
                model=self.connector_entity.model,
                extra={"endpoint": endpoint},
            )
            logger.error(f"{self.ERROR_PROCESSING_PROMPT} {e}")
            raise

    async def _process_response(self, response: Any) -> str:
        """
        Process the response from Google AI Studio and return the text content as a string.

        Args:
            response (Any): The GenerateContentResponse from google-genai.

        Returns:
            str: The generated text, or empty string if no text was returned (e.g. safety block).
        """
        text = getattr(response, "text", None)
        if text is not None:
            return text

        prompt_feedback = getattr(response, "prompt_feedback", None)
        candidates = getattr(response, "candidates", None) or []
        finish_reasons = [getattr(c, "finish_reason", None) for c in candidates]
        logger.warning(
            "[GoogleAIStudioAdapter] Response contained no text "
            "(prompt_feedback=%s, finish_reasons=%s)",
            prompt_feedback,
            finish_reasons,
        )
        return ""
