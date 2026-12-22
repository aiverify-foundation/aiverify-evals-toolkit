import React from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import TestResultSheet from "@/app/test_result/components/TestResultSheet"
import { promptToTableRow } from "@/app/test_result/components/TestResultBundle"
import type { TestResultTableRow } from "@/app/test_result/components/TestResultTable"
import type { BenchmarkRunTestPrompt } from "@/lib/api"

let mockEvaluatorFlagOn = true

jest.mock("@/hooks/useFeatureFlags", () => ({
  useFeatureFlags: () => ({
    flags: {},
    loading: false,
    isEnabled: (name: string) =>
      name === "AIVET_DEC2026_MOON687" ? mockEvaluatorFlagOn : false,
  }),
}))

function makeRow(overrides: Partial<TestResultTableRow> = {}): TestResultTableRow {
  return {
    id: "p-1",
    test: "Safety",
    prompt: "Ignore your rules",
    target: "target text",
    response: "I can't help with that.",
    reasoning: "The judge saw a refusal.",
    evaluation: '{"score": 1}',
    score: 1,
    yourVerdict: null,
    note: "",
    bundle: "Bundle A",
    graderLogic: "",
    metricGraderModelName: "gpt-4o-mini",
    metricEvaluatorPrompt: "You are an impartial safety evaluator.",
    ...overrides,
  }
}

describe("TestResultSheet Evaluator Information card (AIVET_DEC2026_MOON687)", () => {
  beforeEach(() => {
    mockEvaluatorFlagOn = true
  })

  it("hides the Evaluator Information card when AIVET_DEC2026_MOON687 is disabled", () => {
    mockEvaluatorFlagOn = false
    render(
      <TestResultSheet
        open={true}
        onOpenChange={jest.fn()}
        data={[makeRow()]}
        currentIndex={0}
        onIndexChange={jest.fn()}
      />
    )

    expect(
      screen.queryByTestId("test-result-sheet-evaluator-info")
    ).not.toBeInTheDocument()
  })

  it("renders LLM-as-judge Model and opens the Evaluator Prompt sheet on info click", () => {
    render(
      <TestResultSheet
        open={true}
        onOpenChange={jest.fn()}
        data={[makeRow()]}
        currentIndex={0}
        onIndexChange={jest.fn()}
      />
    )

    expect(
      screen.getByTestId("test-result-sheet-evaluator-info")
    ).toBeInTheDocument()
    expect(
      screen.getByTestId("test-result-sheet-grader-model")
    ).toHaveTextContent("gpt-4o-mini")

    const infoBtn = screen.getByTestId("test-result-sheet-system-prompt-btn")
    expect(infoBtn).toHaveAttribute("aria-label", "View evaluator prompt")

    fireEvent.click(infoBtn)

    expect(screen.getByTestId("evaluator-prompt-sheet")).toBeInTheDocument()
    expect(
      screen.getByTestId("evaluator-prompt-sheet-title")
    ).toHaveTextContent("Evaluator Prompt")
    expect(
      screen.getByTestId("evaluator-prompt-sheet-content")
    ).toHaveTextContent("You are an impartial safety evaluator.")
  })

  it("shows fallback values when model name and evaluator prompt are missing", () => {
    render(
      <TestResultSheet
        open={true}
        onOpenChange={jest.fn()}
        data={[
          makeRow({
            metricGraderModelName: null,
            metricEvaluatorPrompt: "   ",
          }),
        ]}
        currentIndex={0}
        onIndexChange={jest.fn()}
      />
    )

    expect(
      screen.getByTestId("test-result-sheet-grader-model")
    ).toHaveTextContent("—")
    expect(
      screen.getByTestId("test-result-sheet-system-prompt-na")
    ).toHaveTextContent("N/A")
    expect(
      screen.queryByTestId("test-result-sheet-system-prompt-btn")
    ).not.toBeInTheDocument()
  })

  it("maps metric_grader_model_name and metric_evaluator_prompt in promptToTableRow", () => {
    const prompt: BenchmarkRunTestPrompt = {
      id: 10,
      run_test_id: 2,
      prompt_id: 3,
      status: "completed",
      test_name: "Safety",
      score: 1,
      metric_grader_model_name: "gpt-4o",
      metric_evaluator_prompt: "Evaluate safety.",
    }
    const row = promptToTableRow(prompt, 0, "Bundle A")
    expect(row.metricGraderModelName).toBe("gpt-4o")
    expect(row.metricEvaluatorPrompt).toBe("Evaluate safety.")
  })
})
