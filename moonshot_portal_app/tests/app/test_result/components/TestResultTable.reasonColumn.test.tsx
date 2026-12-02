import React from "react"
import { render, screen, fireEvent } from "@testing-library/react"
import TestResultTable, {
  type TestResultTableRow,
} from "@/app/test_result/components/TestResultTable"
import { getFacetedFilterCounts } from "@/app/test_result/components/getFilterCounts"
let mockReasonFlagOn = true

jest.mock("@/hooks/useFeatureFlags", () => ({
  useFeatureFlags: () => ({
    flags: {},
    loading: false,
    isEnabled: (name: string) =>
      name === "AIVET_NOV2026_MOON827" ? mockReasonFlagOn : false,
  }),
}))

jest.mock("@/app/test_result/components/TestResultSheet", () => ({
  __esModule: true,
  default: () => null,
}))

function makeRow(overrides: Partial<TestResultTableRow>): TestResultTableRow {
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

describe("TestResultTable Reason column (AIVET_NOV2026_MOON827)", () => {
  beforeEach(() => {
    mockReasonFlagOn = true
  })

  it("shows the Reason header and reasoning text when the flag is on", () => {
    render(<TestResultTable data={[makeRow({})]} />)

    expect(screen.getByText("Reason")).toBeInTheDocument()
    expect(screen.getByText("The judge saw a refusal.")).toBeInTheDocument()
  })

  it("shows N/A in the Reason cell when the judge gave no reasoning", () => {
    render(<TestResultTable data={[makeRow({ reasoning: "N/A" })]} />)

    expect(screen.getByText("N/A")).toBeInTheDocument()
  })

  it("hides the Reason header and text when the flag is off", () => {
    mockReasonFlagOn = false
    render(<TestResultTable data={[makeRow({})]} />)

    expect(screen.queryByText("Reason")).not.toBeInTheDocument()
    expect(screen.queryByText("The judge saw a refusal.")).not.toBeInTheDocument()
    // Neighbouring columns are still rendered.
    expect(screen.getByText("Note")).toBeInTheDocument()
  })

  it("search matches reasoning text only when the flag is on", () => {
    const rows = [
      makeRow({ id: "p-1", prompt: "first prompt", reasoning: "unique-judge-phrase" }),
      makeRow({ id: "p-2", prompt: "second prompt", reasoning: "something else" }),
    ]
    const { unmount } = render(<TestResultTable data={rows} />)
    fireEvent.change(screen.getByPlaceholderText("Search across all columns..."), {
      target: { value: "unique-judge-phrase" },
    })
    expect(screen.getByText("first prompt")).toBeInTheDocument()
    expect(screen.queryByText("second prompt")).not.toBeInTheDocument()
    unmount()

    mockReasonFlagOn = false
    render(<TestResultTable data={rows} />)
    fireEvent.change(screen.getAllByPlaceholderText("Search across all columns...")[0], {
      target: { value: "unique-judge-phrase" },
    })
    expect(screen.queryByText("first prompt")).not.toBeInTheDocument()
  })
})

describe("getFacetedFilterCounts reasoning search", () => {
  const rows = [
    makeRow({ id: "p-1", reasoning: "unique-judge-phrase" }),
    makeRow({ id: "p-2", reasoning: "other" }),
  ]
  const filters = {
    tests: new Set(["Safety"]),
    evaluations: new Set(["Pass"]),
    yourVerdicts: new Set<string | null>(["agree", "disagree", null]),
    adjusted: new Set(["adjusted", "not adjusted"]),
  }
  const labels = new Map([
    ["p-1", "Pass"],
    ["p-2", "Pass"],
  ])

  it("ignores reasoning text in counts by default", () => {
    const counts = getFacetedFilterCounts(rows, filters, "unique-judge-phrase", labels)
    expect(counts.testCounts.get("Safety") ?? 0).toBe(0)
  })

  it("counts reasoning matches when the Reason column is enabled", () => {
    const counts = getFacetedFilterCounts(rows, filters, "unique-judge-phrase", labels, true)
    expect(counts.testCounts.get("Safety")).toBe(1)
  })
})
