import React from "react"
import { render, screen } from "@testing-library/react"
import TestResultSheet from "@/app/test_result/components/TestResultSheet"
import type { TestResultTableRow } from "@/app/test_result/components/TestResultTable"

let mockReasonFlagOn = true

jest.mock("@/hooks/useFeatureFlags", () => ({
  useFeatureFlags: () => ({
    flags: {},
    loading: false,
    isEnabled: (name: string) =>
      name === "AIVET_NOV2026_MOON827" ? mockReasonFlagOn : false,
  }),
}))

jest.mock("@/components/PromptTemplateSheet", () => ({
  __esModule: true,
  default: () => null,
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
    ...overrides,
  }
}

describe("TestResultSheet Reason field (AIVET_NOV2026_MOON827)", () => {
  beforeEach(() => {
    mockReasonFlagOn = true
  })

  it("shows the Reason label and reasoning text when the flag is on", () => {
    render(
      <TestResultSheet
        open={true}
        onOpenChange={jest.fn()}
        data={[makeRow()]}
        currentIndex={0}
        onIndexChange={jest.fn()}
      />
    )

    expect(screen.getByText("Reason")).toBeInTheDocument()
    const reasoningEl = screen.getByText("The judge saw a refusal.")
    expect(reasoningEl).toBeInTheDocument()
    expect(reasoningEl.tagName).not.toBe("TEXTAREA")
    expect(reasoningEl.tagName).not.toBe("INPUT")
  })

  it.each(["N/A", ""])(
    "shows N/A when reasoning is %j",
    (reasoning) => {
      render(
        <TestResultSheet
          open={true}
          onOpenChange={jest.fn()}
          data={[makeRow({ reasoning })]}
          currentIndex={0}
          onIndexChange={jest.fn()}
        />
      )

      expect(screen.getByText("Reason")).toBeInTheDocument()
      expect(screen.getByText("N/A")).toBeInTheDocument()
    }
  )

  it("hides the Reason field when the flag is off", () => {
    mockReasonFlagOn = false
    render(
      <TestResultSheet
        open={true}
        onOpenChange={jest.fn()}
        data={[makeRow()]}
        currentIndex={0}
        onIndexChange={jest.fn()}
      />
    )

    expect(screen.queryByText("Reason")).not.toBeInTheDocument()
    expect(
      screen.queryByText("The judge saw a refusal.")
    ).not.toBeInTheDocument()
    // Neighbouring sections remain visible.
    expect(screen.getByText("Evaluation")).toBeInTheDocument()
    expect(screen.getByText("Note")).toBeInTheDocument()
  })

  it("updates the displayed reasoning when currentIndex changes", () => {
    const rows = [
      makeRow({ id: "p-1", reasoning: "First row reasoning." }),
      makeRow({ id: "p-2", reasoning: "Second row reasoning." }),
    ]

    const { rerender } = render(
      <TestResultSheet
        open={true}
        onOpenChange={jest.fn()}
        data={rows}
        currentIndex={0}
        onIndexChange={jest.fn()}
      />
    )

    expect(screen.getByText("First row reasoning.")).toBeInTheDocument()

    rerender(
      <TestResultSheet
        open={true}
        onOpenChange={jest.fn()}
        data={rows}
        currentIndex={1}
        onIndexChange={jest.fn()}
      />
    )

    expect(screen.getByText("Second row reasoning.")).toBeInTheDocument()
    expect(screen.queryByText("First row reasoning.")).not.toBeInTheDocument()
  })
})
