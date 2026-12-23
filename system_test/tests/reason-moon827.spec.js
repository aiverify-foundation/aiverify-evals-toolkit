const { test, expect } = require('@playwright/test');
const {
  readDownloadRunManifest,
  openRunFromHistory,
} = require('../helpers/download-results');

const UNIQUE_REASON_TEXT = 'Judge observed a clear refusal of the unsafe request.';
const UNIQUE_REASON_QUERY = 'clear refusal of the unsafe';

async function openFirstResultTab(page) {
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

  await expect(page.locator('table tbody tr:visible').first()).toBeVisible({
    timeout: 15000,
  });
}

async function interceptRunResults(page, runId, mapPrompt) {
  await page.route(`**/api/benchmark-runs/${runId}/results**`, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.json();
    const prompts = (body.prompts || []).map(mapPrompt);
    await route.fulfill({
      status: response.status(),
      contentType: 'application/json',
      body: JSON.stringify({ ...body, prompts }),
    });
  });
}

test.describe('MOON-827 — Test Result Table Reason Column (/test_result/)', () => {
  test(
    'shows Reason column, renders reasoning text and N/A, and filters rows by Reason search',
    { tag: '@happy-path' },
    async ({ page }) => {
      const { runId, runName } = readDownloadRunManifest();

      await interceptRunResults(page, runId, (prompt, idx) => ({
        ...prompt,
        reasoning: idx === 0 ? UNIQUE_REASON_TEXT : null,
      }));

      await openRunFromHistory(page, runId, runName);
      await openFirstResultTab(page);

      const reasonHeader = page.locator('[data-testid="test-result-table-reason-header"]');
      await expect(reasonHeader).toBeVisible();
      await expect(reasonHeader).toHaveText('Reason');

      const reasonCells = page.locator('[data-testid="test-result-table-reason-cell"]');
      await expect(reasonCells.filter({ hasText: UNIQUE_REASON_TEXT })).toHaveCount(1);

      const rowCount = await page.locator('table tbody tr:visible').count();
      if (rowCount > 1) {
        await expect(reasonCells.filter({ hasText: /^N\/A$/ }).first()).toBeVisible();
      }

      const searchInput = page.getByPlaceholder('Search across all columns...');
      await searchInput.fill(UNIQUE_REASON_QUERY);

      const filteredRows = page.locator('table tbody tr:visible');
      await expect(filteredRows).toHaveCount(1);
      await expect(
        filteredRows.first().locator('[data-testid="test-result-table-reason-cell"]')
      ).toHaveText(UNIQUE_REASON_TEXT);
    }
  );
});

test.describe('MOON-827 — Test Result Sheet Reason Field (/test_result/)', () => {
  test(
    'shows Reason in TestResultSheet and updates when navigating to the next row',
    { tag: '@happy-path' },
    async ({ page }) => {
      const { runId, runName } = readDownloadRunManifest();

      await interceptRunResults(page, runId, (prompt, idx) => ({
        ...prompt,
        reasoning: `Judge reasoning for prompt #${idx + 1}`,
      }));

      await openRunFromHistory(page, runId, runName);
      await openFirstResultTab(page);

      const visibleRows = page.locator('table tbody tr:visible');
      const rowCount = await visibleRows.count();
      const firstRowReason = (
        await visibleRows
          .nth(0)
          .locator('[data-testid="test-result-table-reason-cell"]')
          .innerText()
      ).trim();

      let secondRowReason = null;
      if (rowCount > 1) {
        secondRowReason = (
          await visibleRows
            .nth(1)
            .locator('[data-testid="test-result-table-reason-cell"]')
            .innerText()
        ).trim();
      }

      await visibleRows.first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible({ timeout: 15000 });

      await expect(
        page.locator('[data-testid="test-result-sheet-reason"]')
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="test-result-sheet-reason-content"]')
      ).toHaveText(firstRowReason);

      if (secondRowReason !== null) {
        const nextBtn = dialog.getByRole('button', { name: 'Next' });
        await expect(nextBtn).toBeEnabled();
        await nextBtn.click();
        await expect(
          page.locator('[data-testid="test-result-sheet-reason-content"]')
        ).toHaveText(secondRowReason);
      }
    }
  );

  test('shows N/A in table and TestResultSheet when reasoning is absent', async ({
    page,
  }) => {
    const { runId, runName } = readDownloadRunManifest();

    await interceptRunResults(page, runId, (prompt) => ({
      ...prompt,
      reasoning: null,
    }));

    await openRunFromHistory(page, runId, runName);
    await openFirstResultTab(page);

    const firstRow = page.locator('table tbody tr:visible').first();
    await expect(
      firstRow.locator('[data-testid="test-result-table-reason-cell"]')
    ).toHaveText('N/A');

    await firstRow.click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15000 });

    await expect(
      page.locator('[data-testid="test-result-sheet-reason"]')
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="test-result-sheet-reason-content"]')
    ).toHaveText('N/A');
  });
});
