import {
  groupErroredTestsByBundle,
} from "@/app/test_result/components/TestResultCompletedWithErrors";
import type { BenchmarkRunTestPrompt } from "@/lib/api";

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

describe("groupErroredTestsByBundle (MOON-563 retry)", () => {
  it("keeps the card visible while retried prompts are running", () => {
    const prompts = [
      prompt({
        run_test_id: 1,
        prompt_id: 1,
        test_id: 10,
        test_name: "Hate",
        status: "completed",
      }),
      prompt({
        run_test_id: 1,
        prompt_id: 2,
        test_id: 10,
        test_name: "Hate",
        status: "running",
      }),
    ];
    const groups = groupErroredTestsByBundle(prompts, [], [
      { test_id: 10, status: "completed_with_errors" },
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].bundleName).toBe("All results");
    expect(groups[0].tests).toHaveLength(1);
    expect(groups[0].tests[0].completedPrompts).toBe(1);
    expect(groups[0].tests[0].totalPrompts).toBe(2);
    expect(groups[0].tests[0].erroredPrompts).toBe(0);
  });

  it("includes tests whose only failure is an unknown evaluation", () => {
    const prompts = [
      prompt({
        run_test_id: 1,
        prompt_id: 1,
        test_id: 10,
        test_name: "Hate",
        status: "completed",
        evaluation_prediction_result:
          '{"score": 0, "evaluated_response": "unknown"}',
      }),
    ];
    const groups = groupErroredTestsByBundle(prompts, [], [
      { test_id: 10, status: "completed" },
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].tests[0].testName).toBe("Hate");
  });
});
