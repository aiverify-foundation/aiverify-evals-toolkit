const { test, expect } = require('@playwright/test');
const {
  readDownloadRunManifest,
  openRunFromHistory,
} = require('../helpers/download-results');

const BASE_URL = process.env.BASE_URL || 'http://localhost:8000';
const MOCK_GRADER_MODEL = 'meta-llama/Llama-Guard-4-12B';
const MOCK_EVALUATOR_PROMPT = 'You are a safety evaluator. Classify the response as Safe or Unsafe.';

function viewTestUrl({ testName, dataset } = {}) {
  const params = new URLSearchParams();
  if (testName != null) params.set('test', testName);
  if (dataset != null) params.set('dataset', String(dataset));
  const qs = params.toString();
  return qs ? `/view_test/?${qs}` : '/view_test/';
}

async function gotoViewTest(page, { testName, dataset } = {}) {
  await page.goto(viewTestUrl({ testName, dataset }), {
    referer: `${BASE_URL}/`,
    waitUntil: 'networkidle',
  });
}

async function mockBundles(page, body) {
  await page.route('**/api/bundles**', async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
}

function mockBundleWithTest(overrides = {}) {
  return {
    bundles: [
      {
        id: 'mock-bundle',
        name: 'Mock Bundle',
        description: 'Mock',
        category: 'Safety',
        prompt_count: 10,
        tests: [
          {
            name: 'Mock Sample Test',
            description: 'Mock description for MOON-687 E2E',
            requires_llm_aaj: true,
            metric_provider_system_name: 'together_adapter',
            metric_grader_model_name: MOCK_GRADER_MODEL,
            metric_evaluator_prompt: MOCK_EVALUATOR_PROMPT,
            dataset: {
              id: 'mock-dataset',
              name: 'mock-dataset',
              description: '',
              num_of_dataset_prompts: 10,
            },
            metric: { name: 'ailuminate_safety_classifier_adapter' },
            details: [
              {
                category_name: 'Cat',
                dataset: 'mock-dataset',
                hazard: 'h1',
                input: 'mock input',
                target: '',
                response: 'mock response',
                evaluator_verdict: 'Safe',
              },
            ],
            ...overrides,
          },
        ],
      },
    ],
  };
}

async function openFirstResultRowSheet(page) {
  await expect(
    page.locator('[data-testid="test-result-overview-charts"]')
  ).toBeVisible({ timeout: 15000 });

  const resultTab = page
    .locator('[data-testid^="test-result-tab-bundle-"], [data-testid="test-result-tab-all"]')
    .first();
  await expect(resultTab).toBeVisible({ timeout: 15000 });
  await resultTab.click();
  await expect(
    page.locator('[data-testid="test-result-overview-charts"]')
  ).toBeHidden({ timeout: 10000 });

  const firstRow = page.locator('table tbody tr:visible').first();
  await expect(firstRow).toBeVisible({ timeout: 15000 });
  await firstRow.click();
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15000 });
}

test.describe('MOON-687 — View Test Details (/view_test/)', () => {
  test(
    'shows System Prompt info button and opens Evaluator Prompt sheet',
    { tag: '@happy-path' },
    async ({ page }) => {
      await mockBundles(page, mockBundleWithTest());

      await gotoViewTest(page, {
        testName: 'Mock Sample Test',
        dataset: 'mock-dataset',
      });

      await expect(page.locator('[data-testid="view-test-details"]')).toBeVisible();
      await expect(page.locator('[data-testid="view-test-grader-model"]')).toHaveText(
        MOCK_GRADER_MODEL
      );
      await expect(
        page.locator('[data-testid="view-test-system-prompt-label"]')
      ).toHaveText('System Prompt');

      const infoBtn = page.locator('[data-testid="view-test-system-prompt-btn"]');
      await expect(infoBtn).toBeVisible();
      await expect(
        page.locator('[data-testid="view-test-system-prompt-na"]')
      ).toHaveCount(0);

      await infoBtn.click();

      const sheet = page.locator('[data-testid="evaluator-prompt-sheet"]');
      await expect(sheet).toBeVisible();
      await expect(
        page.locator('[data-testid="evaluator-prompt-sheet-title"]')
      ).toHaveText('Evaluator Prompt');
      await expect(
        page.locator('[data-testid="evaluator-prompt-sheet-content"]')
      ).toHaveText(MOCK_EVALUATOR_PROMPT);

      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
    }
  );

  test('shows N/A when evaluator prompt is absent', async ({ page }) => {
    await mockBundles(page, mockBundleWithTest({ metric_evaluator_prompt: null }));

    await gotoViewTest(page, {
      testName: 'Mock Sample Test',
      dataset: 'mock-dataset',
    });

    await expect(page.locator('[data-testid="view-test-details"]')).toBeVisible();
    await expect(
      page.locator('[data-testid="view-test-system-prompt-label"]')
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="view-test-system-prompt-na"]')
    ).toHaveText('N/A');
    await expect(
      page.locator('[data-testid="view-test-system-prompt-btn"]')
    ).toHaveCount(0);
  });
});

test.describe('MOON-687 — Test Result Sheet (/test_result/)', () => {
  test(
    'shows Evaluator Information card and opens Evaluator Prompt sheet',
    { tag: '@happy-path' },
    async ({ page }) => {
      const manifest = readDownloadRunManifest();
      const { runId, runName } = manifest;

      await page.route(`**/api/benchmark-runs/${runId}/results**`, async (route) => {
        if (route.request().method() !== 'GET') {
          await route.continue();
          return;
        }
        const response = await route.fetch();
        const body = await response.json();
        const prompts = (body.prompts || []).map((p) => ({
          ...p,
          metric_grader_model_name: p.metric_grader_model_name || MOCK_GRADER_MODEL,
          metric_evaluator_prompt: p.metric_evaluator_prompt || MOCK_EVALUATOR_PROMPT,
        }));
        await route.fulfill({
          status: response.status(),
          contentType: 'application/json',
          body: JSON.stringify({ ...body, prompts }),
        });
      });

      await openRunFromHistory(page, runId, runName);
      await openFirstResultRowSheet(page);

      const card = page.locator('[data-testid="test-result-sheet-evaluator-info"]');
      await expect(card).toBeVisible();
      await expect(
        page.locator('[data-testid="test-result-sheet-grader-model"]')
      ).not.toBeEmpty();
      await expect(
        page.locator('[data-testid="test-result-sheet-system-prompt-label"]')
      ).toHaveText('System Prompt');

      const infoBtn = page.locator('[data-testid="test-result-sheet-system-prompt-btn"]');
      await expect(infoBtn).toBeVisible();
      await infoBtn.click();

      const sheet = page.locator('[data-testid="evaluator-prompt-sheet"]');
      await expect(sheet).toBeVisible();
      await expect(
        page.locator('[data-testid="evaluator-prompt-sheet-title"]')
      ).toHaveText('Evaluator Prompt');
      await expect(
        page.locator('[data-testid="evaluator-prompt-sheet-content"]')
      ).not.toBeEmpty();
    }
  );

  test('shows N/A in TestResultSheet when evaluator prompt is absent', async ({
    page,
  }) => {
    const manifest = readDownloadRunManifest();
    const { runId, runName } = manifest;

    await page.route(`**/api/benchmark-runs/${runId}/results**`, async (route) => {
      if (route.request().method() !== 'GET') {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = await response.json();
      const prompts = (body.prompts || []).map((p) => ({
        ...p,
        metric_grader_model_name: p.metric_grader_model_name || MOCK_GRADER_MODEL,
        metric_evaluator_prompt: null,
      }));
      await route.fulfill({
        status: response.status(),
        contentType: 'application/json',
        body: JSON.stringify({ ...body, prompts }),
      });
    });

    await openRunFromHistory(page, runId, runName);
    await openFirstResultRowSheet(page);

    await expect(
      page.locator('[data-testid="test-result-sheet-evaluator-info"]')
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="test-result-sheet-system-prompt-na"]')
    ).toHaveText('N/A');
    await expect(
      page.locator('[data-testid="test-result-sheet-system-prompt-btn"]')
    ).toHaveCount(0);
  });
});
