import {
  mapRunStatusLabel,
  runStatusBadgeClassName,
} from "@/app/test_result/components/runStatusDisplay";
import { BenchmarkRunTestPrompt } from "@/lib/api";

function prompt(
  overrides: Partial<BenchmarkRunTestPrompt> &
    Pick<BenchmarkRunTestPrompt, "run_test_id" | "prompt_id">
): BenchmarkRunTestPrompt {
  return {
    status: "pending",
    target: "",
    ...overrides,
  };
}

describe("runStatusDisplay", () => {
  it("maps failed run with prompt errors to Completed with Errors", () => {
    const prompts = [
      prompt({ run_test_id: 1, prompt_id: 1, status: "error" }),
    ];
    expect(mapRunStatusLabel("failed", prompts)).toBe("Completed with Errors");
    expect(runStatusBadgeClassName("failed", prompts)).toContain("red");
  });

  it("maps completed run to Complete", () => {
    expect(mapRunStatusLabel("completed", [])).toBe("Complete");
    expect(runStatusBadgeClassName("completed", [])).toContain("green");
  });

  it("maps retry run to Retrying Test Cases with a blue badge (MOON-563)", () => {
    expect(mapRunStatusLabel("retry", [])).toBe("Retrying Test Cases");
    expect(mapRunStatusLabel("RETRY", [])).toBe("Retrying Test Cases");
    expect(runStatusBadgeClassName("retry", [])).toContain("blue");
  });

  it("maps failed run with only unknown evaluations to Completed with Errors", () => {
    const prompts = [
      prompt({
        run_test_id: 1,
        prompt_id: 1,
        status: "completed",
        evaluation_prediction_result:
          '{"score": 0, "evaluated_response": "unknown"}',
      }),
    ];
    expect(mapRunStatusLabel("failed", prompts)).toBe("Completed with Errors");
  });
});
