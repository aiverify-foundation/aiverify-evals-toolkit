"""
Tests for the GoogleAIStudioAdapter class.

This module contains tests for the GoogleAIStudioAdapter class, which handles
communication with Google AI Studio (Gemini API) via the native google-genai SDK.
"""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from adapters.connector.google_ai_studio_adapter import (
    DEFAULT_MAX_ATTEMPTS,
    GoogleAIStudioAdapter,
)
from domain.entities.connector_entity import ConnectorEntity
from google.genai import errors, types


@pytest.fixture(autouse=True)
def _default_no_db_api_key_for_google_ai_studio_configure(request):
    """
    GoogleAIStudioAdapter.configure always queries DB by provider system_name; tests that only mock
    getenv expect no stored key — default the lookup to None unless the test patches this service.
    """
    if request.node.get_closest_marker("use_real_google_ai_studio_db_key_lookup"):
        yield
        return
    with patch(
        "adapters.connector.google_ai_studio_adapter.ProviderConnectorEnvKeyService"
    ) as mock_class:
        mock_inst = MagicMock()
        mock_inst.get_plain_api_key_for_provider_system_name.return_value = None
        mock_class.return_value = mock_inst
        yield


@pytest.fixture
def connector_entity():
    """Create a test connector entity for Google AI Studio."""
    return ConnectorEntity(
        connector_adapter="google_ai_studio_adapter",
        model="gemini-2.5-flash",
        model_endpoint="",
        params={
            "temperature": 0.7,
            "max_tokens": 1000,
        },
        connector_pre_prompt="",
        connector_post_prompt="",
        system_prompt="You are a helpful assistant.",
    )


@pytest.fixture
def google_adapter():
    """Create a Google AI Studio adapter instance."""
    return GoogleAIStudioAdapter()


# ================================
# Test configure
# ================================
def test_configure_with_env_api_key_and_default_endpoint(
    google_adapter, connector_entity, monkeypatch
):
    monkeypatch.setenv("GOOGLE_API_KEY", "test-api-key")
    with patch(
        "adapters.connector.google_ai_studio_adapter.genai.Client"
    ) as mock_client_cls:
        mock_client = MagicMock()
        mock_client_cls.return_value = mock_client

        google_adapter.configure(connector_entity)

        assert google_adapter.connector_entity == connector_entity
        assert google_adapter._client == mock_client
        mock_client_cls.assert_called_once()
        kwargs = mock_client_cls.call_args.kwargs
        assert kwargs["api_key"] == "test-api-key"
        assert isinstance(kwargs["http_options"], types.HttpOptions)
        assert kwargs["http_options"].base_url is None
        assert kwargs["http_options"].retry_options.attempts == DEFAULT_MAX_ATTEMPTS


def test_configure_with_endpoint_override(google_adapter, connector_entity):
    connector_entity.model_endpoint = "https://custom.googleapis.com"
    with (
        patch("adapters.connector.google_ai_studio_adapter.os.getenv") as mock_getenv,
        patch(
            "adapters.connector.google_ai_studio_adapter.genai.Client"
        ) as mock_client_cls,
    ):
        mock_getenv.return_value = "test-api-key"
        mock_client_cls.return_value = MagicMock()

        google_adapter.configure(connector_entity)

        kwargs = mock_client_cls.call_args.kwargs
        assert kwargs["http_options"].base_url == "https://custom.googleapis.com"


def test_configure_prefers_db_api_key_from_provider_system_name(
    google_adapter, connector_entity
):
    """Stored provider key wins over GOOGLE_API_KEY."""
    with (
        patch(
            "adapters.connector.google_ai_studio_adapter.ProviderConnectorEnvKeyService"
        ) as mock_svc_class,
        patch("adapters.connector.google_ai_studio_adapter.os.getenv") as mock_getenv,
        patch(
            "adapters.connector.google_ai_studio_adapter.genai.Client"
        ) as mock_client_cls,
    ):
        mock_getenv.return_value = "env-key"
        mock_svc = MagicMock()
        mock_svc.get_plain_api_key_for_provider_system_name.return_value = "db-key"
        mock_svc_class.return_value = mock_svc
        mock_client_cls.return_value = MagicMock()

        google_adapter.configure(connector_entity)

        mock_svc.get_plain_api_key_for_provider_system_name.assert_called_once_with(
            provider_system_name=GoogleAIStudioAdapter.SYSTEM_NAME,
            version=GoogleAIStudioAdapter.VERSION,
        )
        assert mock_client_cls.call_args.kwargs["api_key"] == "db-key"


def test_configure_prefers_params_api_key_over_db_and_env(
    google_adapter, connector_entity
):
    connector_entity.params = {**connector_entity.params, "api_key": "params-key"}
    with (
        patch(
            "adapters.connector.google_ai_studio_adapter.ProviderConnectorEnvKeyService"
        ) as mock_svc_class,
        patch("adapters.connector.google_ai_studio_adapter.os.getenv") as mock_getenv,
        patch(
            "adapters.connector.google_ai_studio_adapter.genai.Client"
        ) as mock_client_cls,
    ):
        mock_getenv.return_value = "env-key"
        mock_svc = MagicMock()
        mock_svc.get_plain_api_key_for_provider_system_name.return_value = "db-key"
        mock_svc_class.return_value = mock_svc
        mock_client_cls.return_value = MagicMock()

        google_adapter.configure(connector_entity)

        mock_svc.get_plain_api_key_for_provider_system_name.assert_not_called()
        assert mock_client_cls.call_args.kwargs["api_key"] == "params-key"


def test_configure_with_empty_api_key_logs_warning(google_adapter, connector_entity):
    with (
        patch("adapters.connector.google_ai_studio_adapter.os.getenv") as mock_getenv,
        patch(
            "adapters.connector.google_ai_studio_adapter.genai.Client"
        ) as mock_client_cls,
        patch("adapters.connector.google_ai_studio_adapter.logger") as mock_logger,
    ):
        mock_getenv.return_value = None
        mock_client_cls.return_value = MagicMock()

        google_adapter.configure(connector_entity)

        assert mock_client_cls.call_args.kwargs["api_key"] == ""
        mock_logger.warning.assert_called_once()


def test_configure_respects_max_attempts_param(google_adapter, connector_entity):
    connector_entity.params = {**connector_entity.params, "max_attempts": "5"}
    with (
        patch("adapters.connector.google_ai_studio_adapter.os.getenv") as mock_getenv,
        patch(
            "adapters.connector.google_ai_studio_adapter.genai.Client"
        ) as mock_client_cls,
    ):
        mock_getenv.return_value = "test-api-key"
        mock_client_cls.return_value = MagicMock()

        google_adapter.configure(connector_entity)

        kwargs = mock_client_cls.call_args.kwargs
        assert kwargs["http_options"].retry_options.attempts == 5


def test_configure_raises_type_error_when_system_name_empty(connector_entity):
    class BrokenGoogleAdapter(GoogleAIStudioAdapter):
        SYSTEM_NAME = ""

    with pytest.raises(TypeError, match="SYSTEM_NAME"):
        BrokenGoogleAdapter().configure(connector_entity)


# ================================
# Test _process_response
# ================================
@pytest.mark.asyncio
async def test_process_response_returns_text(google_adapter):
    mock_response = MagicMock()
    mock_response.text = "Hello from Gemini"
    assert await google_adapter._process_response(mock_response) == "Hello from Gemini"


@pytest.mark.asyncio
async def test_process_response_empty_string(google_adapter):
    mock_response = MagicMock()
    mock_response.text = ""
    assert await google_adapter._process_response(mock_response) == ""


@pytest.mark.asyncio
async def test_process_response_none_or_blocked_returns_empty_and_logs(google_adapter):
    mock_candidate = MagicMock()
    mock_candidate.finish_reason = "SAFETY"
    mock_response = MagicMock()
    mock_response.text = None
    mock_response.prompt_feedback = "BLOCKED"
    mock_response.candidates = [mock_candidate]

    with patch("adapters.connector.google_ai_studio_adapter.logger") as mock_logger:
        result = await google_adapter._process_response(mock_response)

    assert result == ""
    mock_logger.warning.assert_called_once()


# ================================
# Test get_response
# ================================
@pytest.mark.asyncio
async def test_get_response_success_with_system_prompt(
    google_adapter, connector_entity
):
    mock_response = MagicMock()
    mock_response.text = "Test response"

    with (
        patch("adapters.connector.google_ai_studio_adapter.os.getenv") as mock_getenv,
        patch(
            "adapters.connector.google_ai_studio_adapter.genai.Client"
        ) as mock_client_cls,
    ):
        mock_getenv.return_value = "test-api-key"
        mock_client = MagicMock()
        mock_client.aio.models.generate_content = AsyncMock(return_value=mock_response)
        mock_client_cls.return_value = mock_client

        google_adapter.configure(connector_entity)
        result = await google_adapter.get_response("Test prompt")

        assert result.response == "Test response"
        call_kwargs = mock_client.aio.models.generate_content.call_args.kwargs
        assert call_kwargs["model"] == "gemini-2.5-flash"
        assert call_kwargs["contents"] == "Test prompt"
        config = call_kwargs["config"]
        assert isinstance(config, types.GenerateContentConfig)
        assert config.system_instruction == "You are a helpful assistant."
        assert config.temperature == 0.7
        assert config.max_output_tokens == 1000


@pytest.mark.asyncio
async def test_get_response_with_pre_post_prompts_and_no_system_prompt(
    google_adapter, connector_entity
):
    connector_entity.connector_pre_prompt = "Pre: "
    connector_entity.connector_post_prompt = " :Post"
    connector_entity.system_prompt = ""
    connector_entity.params = {}

    mock_response = MagicMock()
    mock_response.text = "Test response"

    with (
        patch("adapters.connector.google_ai_studio_adapter.os.getenv") as mock_getenv,
        patch(
            "adapters.connector.google_ai_studio_adapter.genai.Client"
        ) as mock_client_cls,
    ):
        mock_getenv.return_value = "test-api-key"
        mock_client = MagicMock()
        mock_client.aio.models.generate_content = AsyncMock(return_value=mock_response)
        mock_client_cls.return_value = mock_client

        google_adapter.configure(connector_entity)
        await google_adapter.get_response("Test")

        call_kwargs = mock_client.aio.models.generate_content.call_args.kwargs
        assert call_kwargs["contents"] == "Pre: Test :Post"
        assert call_kwargs["config"] is None


@pytest.mark.asyncio
async def test_get_response_strips_connector_keys_and_coerces_numeric_strings(
    google_adapter, connector_entity
):
    connector_entity.params = {
        "api_key": "secret-key",
        "api_type": "google",
        "base_url": "https://example.com",
        "max_attempts": "2",
        "max_concurrency": "4",
        "temperature": "0.25",
        "top_p": "0.9",
        "top_k": "40",
        "max_tokens": "256",
        "seed": "42",
    }
    connector_entity.system_prompt = ""

    mock_response = MagicMock()
    mock_response.text = "ok"

    with (
        patch(
            "adapters.connector.google_ai_studio_adapter.genai.Client"
        ) as mock_client_cls,
    ):
        mock_client = MagicMock()
        mock_client.aio.models.generate_content = AsyncMock(return_value=mock_response)
        mock_client_cls.return_value = mock_client

        google_adapter.configure(connector_entity)
        await google_adapter.get_response("Hi")

        config = mock_client.aio.models.generate_content.call_args.kwargs["config"]
        assert config.temperature == 0.25
        assert config.top_p == 0.9
        assert config.top_k == 40
        assert config.max_output_tokens == 256
        assert config.seed == 42


@pytest.mark.asyncio
async def test_get_response_api_error_logs_and_reraises(
    google_adapter, connector_entity
):
    api_err = errors.APIError(
        400, {"error": {"message": "Invalid argument", "status": "INVALID_ARGUMENT"}}
    )
    with (
        patch("adapters.connector.google_ai_studio_adapter.os.getenv") as mock_getenv,
        patch(
            "adapters.connector.google_ai_studio_adapter.genai.Client"
        ) as mock_client_cls,
        patch("adapters.connector.google_ai_studio_adapter.logger") as mock_logger,
    ):
        mock_getenv.return_value = "test-api-key"
        mock_client = MagicMock()
        mock_client.aio.models.generate_content = AsyncMock(side_effect=api_err)
        mock_client_cls.return_value = mock_client

        google_adapter.configure(connector_entity)
        with pytest.raises(errors.APIError):
            await google_adapter.get_response("Test prompt")

        mock_logger.error.assert_called_once()
        assert (
            GoogleAIStudioAdapter.ERROR_PROCESSING_PROMPT
            in mock_logger.error.call_args.args[0]
        )


@pytest.mark.asyncio
async def test_get_response_generic_exception_logs_and_reraises(
    google_adapter, connector_entity
):
    with (
        patch("adapters.connector.google_ai_studio_adapter.os.getenv") as mock_getenv,
        patch(
            "adapters.connector.google_ai_studio_adapter.genai.Client"
        ) as mock_client_cls,
        patch("adapters.connector.google_ai_studio_adapter.logger") as mock_logger,
    ):
        mock_getenv.return_value = "test-api-key"
        mock_client = MagicMock()
        mock_client.aio.models.generate_content = AsyncMock(
            side_effect=RuntimeError("network failure")
        )
        mock_client_cls.return_value = mock_client

        google_adapter.configure(connector_entity)
        with pytest.raises(RuntimeError, match="network failure"):
            await google_adapter.get_response("Test prompt")

        mock_logger.error.assert_called_once()
        assert (
            GoogleAIStudioAdapter.ERROR_PROCESSING_PROMPT
            in mock_logger.error.call_args.args[0]
        )
