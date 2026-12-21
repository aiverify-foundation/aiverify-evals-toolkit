import { render, screen, waitFor } from "@/tests/utils/test-utils";
import { fireEvent } from "@testing-library/react";
import TestResultApp from "@/app/test_result/components/TestResultApp";
import React from "react";
import { ApiError } from "@/lib/api";
import { FeatureFlagNames } from "@/lib/featureFlags";

const mockFetchBenchmarkRunResults = jest.fn();
const mockPatchBenchmarkRunName = jest.fn();
const mockIsEnabled = jest.fn();

jest.mock("@/app/test_result/components/TestResultOverview", () => ({
  __esModule: true,
  default: () => <div data-testid="overview-mock" />,
}));

jest.mock("@/app/test_result/components/TestResultBundle", () => ({
  __esModule: true,
  default: () => null,
}));

// Next.js returns a stable URLSearchParams instance; a fresh one per render would
// retrigger the page's runId effect on every re-render.
const mockSearchParams = new URLSearchParams("runId=12");
jest.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams,
}));

jest.mock("@/hooks/useFeatureFlags", () => ({
  useFeatureFlags: () => ({
    flags: {},
    loading: false,
    isEnabled: (name: string) => mockIsEnabled(name),
  }),
}));

jest.mock("@/lib/api", () => {
  const actual = jest.requireActual("@/lib/api") as Record<string, unknown>;
  return {
    ...actual,
    fetchBenchmarkRunResults: (...args: unknown[]) =>
      mockFetchBenchmarkRunResults(...args),
    patchBenchmarkRunName: (...args: unknown[]) =>
      mockPatchBenchmarkRunName(...args),
  };
});

function runResponse() {
  return {
    run: {
      id: 12,
      name: "Acme run",
      status: "completed",
      endpoint_type: "openai",
      endpoint_config_name: "gpt-4",
    },
    bundles: [],
    prompts: [],
    test_margin_of_error: [],
    test_run_status: [],
  };
}

async function openTitleEditor() {
  const title = await screen.findByRole("button", { name: "Acme run" });
  fireEvent.click(title);
}

describe("TestResultApp report title rename", () => {
  beforeEach(() => {
    mockIsEnabled.mockImplementation(
      (name: string) => name === FeatureFlagNames.AIVET_DEC2026_MOON840
    );
    mockFetchBenchmarkRunResults.mockResolvedValue(runResponse());
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("keeps a plain heading when the feature flag is off", async () => {
    mockIsEnabled.mockReturnValue(false);
    render(<TestResultApp />);

    await waitFor(() => {
      expect(screen.getByTestId("test-result-report-name")).toHaveTextContent(
        "Acme run"
      );
    });
    expect(screen.getByTestId("test-result-report-name").tagName).toBe("H1");
    expect(
      screen.queryByRole("button", { name: /save test run name/i })
    ).not.toBeInTheDocument();
  });

  it("opens the inline editor when the title is clicked and reverts on cross", async () => {
    render(<TestResultApp />);

    await openTitleEditor();

    const input = screen.getByLabelText("Edit test run name") as HTMLInputElement;
    expect(input.value).toBe("Acme run");

    fireEvent.change(input, { target: { value: "Draft" } });
    fireEvent.click(screen.getByLabelText("Cancel editing test run name"));

    expect(screen.queryByLabelText("Edit test run name")).not.toBeInTheDocument();
    expect(screen.getByTestId("test-result-report-name")).toHaveTextContent(
      "Acme run"
    );
    expect(mockPatchBenchmarkRunName).not.toHaveBeenCalled();
  });

  it("shows the uniqueness error when the name is taken", async () => {
    mockPatchBenchmarkRunName.mockRejectedValueOnce(
      new ApiError("Test name needs to be unique", 409, "Conflict")
    );
    render(<TestResultApp />);

    await openTitleEditor();
    const input = screen.getByLabelText("Edit test run name");
    fireEvent.change(input, { target: { value: "Taken" } });
    fireEvent.click(screen.getByLabelText("Save test run name"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Test name needs to be unique"
    );
    expect(input.className).toContain("border-red-500");
  });

  it("saves the new name in the report header on success", async () => {
    mockPatchBenchmarkRunName.mockResolvedValueOnce({
      ...runResponse().run,
      name: "Renamed run",
    });
    render(<TestResultApp />);

    await openTitleEditor();
    fireEvent.change(screen.getByLabelText("Edit test run name"), {
      target: { value: "Renamed run" },
    });
    fireEvent.click(screen.getByLabelText("Save test run name"));

    await waitFor(() => {
      expect(mockPatchBenchmarkRunName).toHaveBeenCalledWith(12, "Renamed run");
    });
    await waitFor(() => {
      expect(screen.getByTestId("test-result-report-name")).toHaveTextContent(
        "Renamed run"
      );
    });
  });
});
