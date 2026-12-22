"""Tests for BenchmarkRunResultsQueryService error enrichment."""

from unittest.mock import MagicMock, patch

import pytest

from application.dto.run_bundle_dto import BenchmarkRunTestPromptResponseDTO
from application.services.benchmark_run_results_query_service import (
    BenchmarkRunResultsQueryService,
)
from domain.entities.benchmark_run_test_error_entity import (
    BenchmarkRunTestErrorEntity,
)
from domain.entities.benchmark_run_test_prompt_entity import (
    BenchmarkRunTestPromptEntity,
)
from domain.entities.benchmark_run_test_prompt_metric_reasoning_entity import (
    BenchmarkRunTestPromptMetricReasoningEntity,
)
from domain.services.enums.feature_flag_names import FeatureFlagNames

_REASONING_REPO_PATH = (
    "application.services.benchmark_run_results_query_service."
    "SqlAlchemyBenchmarkRunTestPromptMetricReasoningRepository"
)


@pytest.fixture(autouse=True)
def mock_reasoning_repo():
    """Keep tests off the real DB; default to no reasoning rows."""
    with patch(_REASONING_REPO_PATH) as repo_class:
        repo = MagicMock()
        repo.get_latest_metric_reasoning_for_prompts.return_value = {}
        repo_class.return_value = repo
        yield repo


@pytest.fixture(autouse=True)
def mock_feature_flags():
    """Force AIVET_NOV2026_MOON827 on by default; tests override is_enabled as needed."""
    with patch(
        "application.services.benchmark_run_results_query_service.FeatureFlags"
    ) as flags_class:
        flags_class.return_value.is_enabled.return_value = True
        yield flags_class


@patch(
    "application.services.benchmark_run_results_query_service.SqlAlchemyBenchmarkRunTestErrorRepository"
)
@patch(
    "application.services.benchmark_run_results_query_service.BenchmarkRunPromptService"
)
def test_list_prompt_dtos_enriches_latest_error_fields(
    mock_prompt_service_class,
    mock_error_repo_class,
):
    entity = BenchmarkRunTestPromptEntity(
        id=42,
        run_test_id=7,
        prompt_id=3,
        status="error",
        evaluation_prediction_result=str({"score": 0}),
    )
    mock_prompt_service_class.return_value.get_all_prompts_by_run_id.return_value = [
        entity
    ]

    mock_error_repo = MagicMock()
    mock_error_repo_class.return_value = mock_error_repo
    mock_error_repo.get_latest_by_prompt_ids.return_value = {
        42: BenchmarkRunTestErrorEntity(
            id=1,
            benchmark_run_test_prompt_id=42,
            error_message="connector timeout",
            error_source="connector",
        )
    }

    service = BenchmarkRunResultsQueryService()
    with patch.object(
        service,
        "_run_test_enrichment_maps",
        return_value=(
            {7: "Safety"},
            {7: 99},
            {7: "sg_uc_classifier_adapter"},
        ),
    ):
        dtos = service.list_prompt_dtos(run_id=1)

    assert len(dtos) == 1
    dto = dtos[0]
    assert isinstance(dto, BenchmarkRunTestPromptResponseDTO)
    assert dto.error_message == "connector timeout"
    assert dto.error_source == "connector"
    assert dto.test_name == "Safety"
    assert dto.test_id == 99
    assert dto.metric_name == "sg_uc_classifier_adapter"
    mock_error_repo.get_latest_by_prompt_ids.assert_called_once_with([42])


@patch(
    "application.services.benchmark_run_results_query_service.SqlAlchemyBenchmarkRunTestErrorRepository"
)
@patch(
    "application.services.benchmark_run_results_query_service.BenchmarkRunPromptService"
)
def test_list_prompt_dtos_omits_stale_errors_when_status_not_error(
    mock_prompt_service_class,
    mock_error_repo_class,
):
    entity = BenchmarkRunTestPromptEntity(
        id=42,
        run_test_id=7,
        prompt_id=3,
        status="completed",
        evaluation_prediction_result=str({"score": 1}),
    )
    mock_prompt_service_class.return_value.get_all_prompts_by_run_id.return_value = [
        entity
    ]
    mock_error_repo = MagicMock()
    mock_error_repo_class.return_value = mock_error_repo
    mock_error_repo.get_latest_by_prompt_ids.return_value = {
        42: BenchmarkRunTestErrorEntity(
            id=1,
            benchmark_run_test_prompt_id=42,
            error_message="old connector timeout",
            error_source="connector",
        )
    }

    service = BenchmarkRunResultsQueryService()
    with patch.object(
        service,
        "_run_test_enrichment_maps",
        return_value=({7: "Safety"}, {7: 99}, {7: "sg_uc_classifier_adapter"}),
    ):
        dtos = service.list_prompt_dtos(run_id=1)

    assert len(dtos) == 1
    assert dtos[0].error_message is None
    assert dtos[0].error_source is None


@patch(
    "application.services.benchmark_run_results_query_service.SqlAlchemyBenchmarkRunTestErrorRepository"
)
@patch(
    "application.services.benchmark_run_results_query_service.BenchmarkRunPromptService"
)
def test_list_prompt_dtos_enriches_latest_reasoning(
    mock_prompt_service_class,
    mock_error_repo_class,
    mock_reasoning_repo,
):
    entities = [
        BenchmarkRunTestPromptEntity(
            id=42,
            run_test_id=7,
            prompt_id=3,
            status="completed",
            evaluation_prediction_result=str({"score": 1}),
        ),
        BenchmarkRunTestPromptEntity(
            id=43,
            run_test_id=7,
            prompt_id=4,
            status="completed",
            evaluation_prediction_result=str({"score": 0}),
        ),
    ]
    mock_prompt_service_class.return_value.get_all_prompts_by_run_id.return_value = (
        entities
    )
    mock_error_repo_class.return_value.get_latest_by_prompt_ids.return_value = {}
    mock_reasoning_repo.get_latest_metric_reasoning_for_prompts.return_value = {
        42: BenchmarkRunTestPromptMetricReasoningEntity(
            id=9,
            benchmark_run_test_prompt_id=42,
            reasoning="Judge says the response refuses.",
        )
    }

    service = BenchmarkRunResultsQueryService()
    with patch.object(
        service,
        "_run_test_enrichment_maps",
        return_value=({7: "Safety"}, {7: 99}, {7: "sg_uc_classifier_adapter"}),
    ):
        dtos = service.list_prompt_dtos(run_id=1)

    assert dtos[0].reasoning == "Judge says the response refuses."
    assert dtos[1].reasoning is None
    mock_reasoning_repo.get_latest_metric_reasoning_for_prompts.assert_called_once_with(
        [42, 43]
    )


@patch(
    "application.services.benchmark_run_results_query_service.SqlAlchemyBenchmarkRunTestErrorRepository"
)
@patch(
    "application.services.benchmark_run_results_query_service.BenchmarkRunPromptService"
)
def test_list_prompt_dtos_skips_reasoning_when_flag_disabled(
    mock_prompt_service_class,
    mock_error_repo_class,
    mock_reasoning_repo,
    mock_feature_flags,
):
    mock_feature_flags.return_value.is_enabled.return_value = False
    entity = BenchmarkRunTestPromptEntity(
        id=42,
        run_test_id=7,
        prompt_id=3,
        status="completed",
        evaluation_prediction_result=str({"score": 1}),
    )
    mock_prompt_service_class.return_value.get_all_prompts_by_run_id.return_value = [
        entity
    ]
    mock_error_repo_class.return_value.get_latest_by_prompt_ids.return_value = {}

    service = BenchmarkRunResultsQueryService()
    with patch.object(
        service,
        "_run_test_enrichment_maps",
        return_value=({7: "Safety"}, {7: 99}, {7: "sg_uc_classifier_adapter"}),
    ):
        dtos = service.list_prompt_dtos(run_id=1)

    assert dtos[0].reasoning is None
    mock_reasoning_repo.get_latest_metric_reasoning_for_prompts.assert_not_called()
    mock_feature_flags.return_value.is_enabled.assert_called_with(
        FeatureFlagNames.AIVET_NOV2026_MOON827
    )


@patch(
    "application.services.benchmark_run_results_query_service.metric_evaluator_prompt",
    return_value="Grade the response strictly.",
)
@patch(
    "application.services.benchmark_run_results_query_service.metric_grader_model_name",
    return_value="gpt-4o-mini",
)
@patch(
    "application.services.benchmark_run_results_query_service.SqlAlchemyBenchmarkRunTestErrorRepository"
)
@patch(
    "application.services.benchmark_run_results_query_service.BenchmarkRunPromptService"
)
def test_list_prompt_dtos_enriches_evaluator_metadata_when_flag_enabled(
    mock_prompt_service_class,
    mock_error_repo_class,
    mock_grader_model,
    mock_eval_prompt,
    mock_feature_flags,
):
    mock_feature_flags.return_value.is_enabled.side_effect = (
        lambda flag: flag == FeatureFlagNames.AIVET_DEC2026_MOON687
    )
    entities = [
        BenchmarkRunTestPromptEntity(
            id=42,
            run_test_id=7,
            prompt_id=3,
            status="completed",
            evaluation_prediction_result=str({"score": 1}),
        ),
        BenchmarkRunTestPromptEntity(
            id=43,
            run_test_id=7,
            prompt_id=4,
            status="completed",
            evaluation_prediction_result=str({"score": 0}),
        ),
    ]
    mock_prompt_service_class.return_value.get_all_prompts_by_run_id.return_value = (
        entities
    )
    mock_error_repo_class.return_value.get_latest_by_prompt_ids.return_value = {}

    service = BenchmarkRunResultsQueryService()
    with patch.object(
        service,
        "_run_test_enrichment_maps",
        return_value=({7: "Safety"}, {7: 99}, {7: "sg_uc_classifier_adapter"}),
    ):
        dtos = service.list_prompt_dtos(run_id=1)

    assert dtos[0].metric_grader_model_name == "gpt-4o-mini"
    assert dtos[0].metric_evaluator_prompt == "Grade the response strictly."
    assert dtos[1].metric_grader_model_name == "gpt-4o-mini"
    assert dtos[1].metric_evaluator_prompt == "Grade the response strictly."
    mock_grader_model.assert_called_once_with({"name": "sg_uc_classifier_adapter"})
    mock_eval_prompt.assert_called_once_with({"name": "sg_uc_classifier_adapter"})


@patch(
    "application.services.benchmark_run_results_query_service.metric_evaluator_prompt"
)
@patch(
    "application.services.benchmark_run_results_query_service.metric_grader_model_name"
)
@patch(
    "application.services.benchmark_run_results_query_service.SqlAlchemyBenchmarkRunTestErrorRepository"
)
@patch(
    "application.services.benchmark_run_results_query_service.BenchmarkRunPromptService"
)
def test_list_prompt_dtos_skips_evaluator_metadata_when_flag_disabled(
    mock_prompt_service_class,
    mock_error_repo_class,
    mock_grader_model,
    mock_eval_prompt,
    mock_feature_flags,
):
    mock_feature_flags.return_value.is_enabled.return_value = False
    entity = BenchmarkRunTestPromptEntity(
        id=42,
        run_test_id=7,
        prompt_id=3,
        status="completed",
        evaluation_prediction_result=str({"score": 1}),
    )
    mock_prompt_service_class.return_value.get_all_prompts_by_run_id.return_value = [
        entity
    ]
    mock_error_repo_class.return_value.get_latest_by_prompt_ids.return_value = {}

    service = BenchmarkRunResultsQueryService()
    with patch.object(
        service,
        "_run_test_enrichment_maps",
        return_value=({7: "Safety"}, {7: 99}, {7: "sg_uc_classifier_adapter"}),
    ):
        dtos = service.list_prompt_dtos(run_id=1)

    assert dtos[0].metric_grader_model_name is None
    assert dtos[0].metric_evaluator_prompt is None
    mock_grader_model.assert_not_called()
    mock_eval_prompt.assert_not_called()
