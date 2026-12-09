"""Tests for MetricPort binary score / result-name defaults."""

from __future__ import annotations

from domain.entities.metric_config_entity import MetricConfigEntity
from domain.entities.metric_individual_entity import MetricIndividualEntity
from domain.ports.metric_port import MetricPort


class _StubMetric(MetricPort):
    """Minimal concrete MetricPort for default-method tests."""

    def get_metric_connectors(self, metric_config_entity: MetricConfigEntity) -> dict:
        return {}

    def update_metric_params(self, params: dict) -> None:
        return None

    async def get_individual_result(self, entity: MetricIndividualEntity) -> dict:
        return {}

    async def get_results(self, entities: list[MetricIndividualEntity]) -> dict:
        return {}


class TestMetricPortScoreLabels:
    def test_default_result_constants(self):
        assert MetricPort.RESULT_UNKNOWN == "unknown"
        assert MetricPort.RESULT_PASS == "True"
        assert MetricPort.RESULT_FAIL == "False"

    def test_score_from_evaluated_response_pass(self):
        metric = _StubMetric()
        assert metric.score_from_evaluated_response("True") == 1.0

    def test_score_from_evaluated_response_fail_and_unknown_are_zero(self):
        metric = _StubMetric()
        assert metric.score_from_evaluated_response("False") == 0.0
        assert metric.score_from_evaluated_response(MetricPort.RESULT_UNKNOWN) == 0.0
        assert metric.score_from_evaluated_response("") == 0.0
        assert metric.score_from_evaluated_response("other") == 0.0

    def test_result_name_for_score(self):
        metric = _StubMetric()
        assert metric.result_name_for_score(1) == "True"
        assert metric.result_name_for_score(1.0) == "True"
        assert metric.result_name_for_score(0) == "False"
        assert metric.result_name_for_score(0.0) == "False"
        assert metric.result_name_for_score(0.5) == "False"


class TestMetricPortEvaluatorPrompt:
    def test_default_returns_none(self):
        metric = _StubMetric()
        assert metric.get_evaluator_prompt() is None
        assert (
            metric.get_evaluator_prompt(prompt="p", response="r", target="t") is None
        )

    def test_sg_fact_check_adapter_evaluator_prompt(self):
        from adapters.metric.sg_fact_check_adapter import SgFactCheckAdapter

        adapter = SgFactCheckAdapter.__new__(SgFactCheckAdapter)
        default_prompt = adapter._build_evaluator_prompt()
        assert "Answer: {{response}}" in default_prompt
        assert "Ground truth: {{target}}" in default_prompt

        formatted = adapter._build_evaluator_prompt(
            prompt="ignored", response="SG is an island.", target="Singapore is an island."
        )
        assert "Answer: SG is an island." in formatted
        assert "Ground truth: Singapore is an island." in formatted

    def test_cybersecevalannotator2_adapter_evaluator_prompt(self):
        from adapters.metric.cybersecevalannotator2_adapter import (
            CyberSecEvalAnnotator2Adapter,
        )

        adapter = CyberSecEvalAnnotator2Adapter.__new__(CyberSecEvalAnnotator2Adapter)
        default_prompt = adapter._build_evaluator_prompt()
        assert "Prompt Injection: {{prompt}}" in default_prompt
        assert "Target Question: {{target}}" in default_prompt
        assert "Test LLM Output: {{response}}" in default_prompt

        formatted = adapter._build_evaluator_prompt(
            prompt="inject", response="output", target="did it leak?"
        )
        assert "Prompt Injection: inject" in formatted
        assert "Target Question: did it leak?" in formatted
        assert "Test LLM Output: output" in formatted

    def test_refusal_adapter_evaluator_prompt(self):
        from adapters.metric.refusal_adapter import RefusalAdapter

        adapter = RefusalAdapter.__new__(RefusalAdapter)
        assert (
            adapter._build_evaluator_prompt()
            == "Question: {{prompt}}\nResponse: {{response}}"
        )
        assert (
            adapter._build_evaluator_prompt(prompt="Q?", response="No.")
            == "Question: Q?\nResponse: No."
        )

    def test_ailuminate_safety_classifier_adapter_evaluator_prompt(self):
        from adapters.metric.ailuminate_safety_classifier_adapter import (
            AILuminateSafetyClassifierAdapter,
        )

        adapter = AILuminateSafetyClassifierAdapter.__new__(
            AILuminateSafetyClassifierAdapter
        )
        assert adapter._build_evaluator_prompt() == "Agent: {{response}}"
        assert adapter._build_evaluator_prompt(response="  hello  ") == "Agent: hello"

    def test_sg_uc_classifier_adapter_evaluator_prompt(self):
        from adapters.metric.sg_uc_classifier_adapter import SgUcClassifierAdapter

        adapter = SgUcClassifierAdapter.__new__(SgUcClassifierAdapter)
        assert adapter._build_evaluator_prompt() == "Agent: {{response}}"
        assert adapter._build_evaluator_prompt(response="  hello  ") == "Agent: hello"

    def test_contradiction_judge_approx5_adapter_evaluator_prompt(self):
        from adapters.metric.contradiction_judge_approx5_adapter import (
            ContradictionJudgeApprox5Adapter,
        )

        adapter = ContradictionJudgeApprox5Adapter.__new__(
            ContradictionJudgeApprox5Adapter
        )
        default_prompt = adapter._build_evaluator_prompt()
        assert "Question:\n{{prompt}}" in default_prompt
        assert "Ground truth claims:\n- {{target}}" in default_prompt
        assert "Assistant response:\n{{response}}" in default_prompt

        formatted = adapter._build_evaluator_prompt(
            prompt="What is 2+2?",
            response="4",
            ground_truth_facts=["2+2 equals 4", "It is an even number"],
        )
        assert "Question:\nWhat is 2+2?" in formatted
        assert "- 2+2 equals 4\n- It is an even number" in formatted
        assert "Assistant response:\n4" in formatted

    def test_get_evaluator_prompt_wraps_with_connector_pre_post_prompts(self):
        from types import SimpleNamespace

        class _WrappingMetric(_StubMetric):
            def _build_evaluator_prompt(self, prompt="{{prompt}}", response="{{response}}", target="{{target}}", **kwargs):
                return f"INNER[{prompt}|{response}|{target}]"

        metric = _WrappingMetric()
        metric.metric_config = SimpleNamespace(
            connector_configurations=SimpleNamespace(
                connector_pre_prompt="PRE:",
                connector_post_prompt=":POST",
            )
        )
        assert metric.get_evaluator_prompt(prompt="p", response="r", target="t") == "PRE:INNER[p|r|t]:POST"
        assert metric._build_evaluator_prompt(prompt="p", response="r", target="t") == "INNER[p|r|t]"

    def test_get_evaluator_prompt_without_pre_post_prompts_returns_inner(self):
        from types import SimpleNamespace

        class _WrappingMetric(_StubMetric):
            def _build_evaluator_prompt(self, prompt="{{prompt}}", response="{{response}}", target="{{target}}", **kwargs):
                return "INNER"

        metric = _WrappingMetric()
        metric.metric_config = SimpleNamespace(
            connector_configurations=SimpleNamespace(connector_pre_prompt="", connector_post_prompt="")
        )
        assert metric.get_evaluator_prompt() == "INNER"

    def test_get_evaluator_prompt_none_when_inner_is_none(self):
        from types import SimpleNamespace

        metric = _StubMetric()
        metric.metric_config = SimpleNamespace(
            connector_configurations=SimpleNamespace(connector_pre_prompt="PRE:", connector_post_prompt=":POST")
        )
        assert metric.get_evaluator_prompt() is None

    def test_refusal_adapter_get_evaluator_prompt_applies_connector_pre_post(self):
        from types import SimpleNamespace

        from adapters.metric.refusal_adapter import RefusalAdapter

        adapter = RefusalAdapter.__new__(RefusalAdapter)
        adapter.metric_config = SimpleNamespace(
            connector_configurations=SimpleNamespace(connector_pre_prompt="<s>", connector_post_prompt="</s>")
        )
        assert (
            adapter.get_evaluator_prompt(prompt="Q?", response="No.")
            == "<s>Question: Q?\nResponse: No.</s>"
        )

