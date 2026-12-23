const { test, expect } = require('@playwright/test');
const {
  getToModelSelectionCard,
  selectProviderByName,
  openAddNewModelSheet,
  openEditModelSheetByName,
  openModelDropdownWithOptions,
  editModelSheet,
  mockTestConnection,
  clearProviderApiKeyBySystemName,
} = require('../utils/modelSelection');

const GOOGLE_AI_STUDIO_SYSTEM_NAME = 'google_ai_studio_adapter';
const GOOGLE_AI_STUDIO_NAME = 'Google AI Studio';
const GOOGLE_AI_STUDIO_DEFAULT_MODEL = 'gemini-2.5-flash';
const GOOGLE_AI_STUDIO_EXPLANATION =
  'Enter a Google AI Studio model ID, e.g. gemini-2.5-flash';

async function setupGoogleAIStudio(page) {
  await getToModelSelectionCard(page);
  await selectProviderByName(page, /Google AI Studio/i);
}

async function fillGoogleModelAndToken(
  sheet,
  { model = GOOGLE_AI_STUDIO_DEFAULT_MODEL, token = 'AIza-e2e-test-key' } = {}
) {
  await sheet.locator('#model').fill(model);
  await sheet.locator('#token').fill(token);
}

async function clickTestAndWaitEnabled(sheet) {
  await sheet.getByTestId('edit-model-test-connection').click();
  await expect(sheet.getByTestId('edit-model-save')).toBeEnabled({ timeout: 15000 });
}

test.describe('MOON-818 — Google AI Studio Provider', () => {
  // Shared E2E DB: keep serial so create/edit/api-key tests do not race.
  test.describe.configure({ mode: 'serial' });

  test.afterAll(() => {
    clearProviderApiKeyBySystemName(GOOGLE_AI_STUDIO_SYSTEM_NAME);
  });

  test.describe('API & Provider Discovery', { tag: '@happy-path' }, () => {
    test('GET /api/providers exposes Google AI Studio with adapter defaults', async ({
      request,
    }) => {
      const res = await request.get('/api/providers');
      expect(res.ok()).toBeTruthy();

      const providers = await res.json();
      expect(Array.isArray(providers)).toBeTruthy();

      const googleProvider = providers.find(
        (p) => p.system_name === GOOGLE_AI_STUDIO_SYSTEM_NAME
      );
      expect(googleProvider).toBeTruthy();
      expect(googleProvider.name).toBe(GOOGLE_AI_STUDIO_NAME);
      expect(googleProvider.defaultModel).toBe(GOOGLE_AI_STUDIO_DEFAULT_MODEL);
      expect(googleProvider.modelTextboxExplanation).toBe(GOOGLE_AI_STUDIO_EXPLANATION);
      expect(googleProvider.defaultConfigPairs).toMatchObject({ temperature: '1.0' });
    });

    test('GET /api/providers/by-system-name/google_ai_studio_adapter/latest-details returns 200', async ({
      request,
    }) => {
      const res = await request.get(
        `/api/providers/by-system-name/${GOOGLE_AI_STUDIO_SYSTEM_NAME}/latest-details`
      );
      expect(res.status()).toBe(200);

      const details = await res.json();
      expect(details.provider).toBeTruthy();
      expect(details.provider.system_name).toBe(GOOGLE_AI_STUDIO_SYSTEM_NAME);
      expect(details.provider.name).toBe(GOOGLE_AI_STUDIO_NAME);
    });
  });

  test.describe('Model Selection & Edit Model Configuration Sheet', { tag: '@happy-path' }, () => {
    test('selecting Google AI Studio and opening Add New Model shows adapter defaults', async ({
      page,
    }) => {
      await setupGoogleAIStudio(page);
      await openAddNewModelSheet(page);
      const sheet = editModelSheet(page);

      const providerDisplay = sheet.getByTestId('edit-model-provider-display');
      await expect(providerDisplay).toHaveText(GOOGLE_AI_STUDIO_NAME);
      await expect(providerDisplay.locator('input')).toHaveCount(0);

      await expect(sheet.locator('#modelConfig')).toHaveValue('New Model');
      await expect(sheet.locator('#model')).toHaveValue('');
      await expect(sheet.locator('#model')).toHaveAttribute(
        'placeholder',
        GOOGLE_AI_STUDIO_DEFAULT_MODEL
      );
      await expect(sheet.getByText(GOOGLE_AI_STUDIO_EXPLANATION)).toBeVisible();
      await expect(sheet.getByTestId('edit-model-param-key-0')).toHaveValue('temperature');
      await expect(sheet.getByTestId('edit-model-param-value-0')).toHaveValue('1.0');
    });

    test('tests connection, saves a new Google AI Studio model config, and reopens it for edit', async ({
      page,
    }) => {
      clearProviderApiKeyBySystemName(GOOGLE_AI_STUDIO_SYSTEM_NAME);
      const mock = await mockTestConnection(page, { success: true });

      const configName = `E2E Gemini Config ${Date.now()}`;
      await setupGoogleAIStudio(page);
      await openAddNewModelSheet(page);
      const sheet = editModelSheet(page);

      await sheet.locator('#modelConfig').fill(configName);
      await fillGoogleModelAndToken(sheet, {
        model: GOOGLE_AI_STUDIO_DEFAULT_MODEL,
        token: 'AIza-e2e-test-key',
      });

      await expect(sheet.getByTestId('edit-model-save')).toBeDisabled();
      await clickTestAndWaitEnabled(sheet);
      await expect(sheet.getByTestId('edit-model-test-result')).toContainText('Test Passed');

      const testReqBody = mock.getLastRequestBody();
      expect(testReqBody).toBeTruthy();
      expect(testReqBody.model_name).toBe(GOOGLE_AI_STUDIO_DEFAULT_MODEL);
      expect(testReqBody.api_key).toBe('AIza-e2e-test-key');
      expect(testReqBody.savedConfigPairs).toMatchObject({ temperature: '1.0' });
      expect(testReqBody.llm_provider_id).toBeTruthy();

      const createResponsePromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/database-model-configs') &&
          res.request().method() === 'POST' &&
          res.ok()
      );
      await sheet.getByTestId('edit-model-save').click();
      await createResponsePromise;
      await expect(sheet).not.toBeVisible({ timeout: 15000 });

      // Verify saved config appears in model dropdown and reopens with saved values
      await openModelDropdownWithOptions(page);
      await expect(
        page.locator('[data-testid^="model-option-"]').filter({ hasText: configName })
      ).toBeVisible({ timeout: 10000 });

      // Close dropdown then reopen edit sheet via helper
      await page.keyboard.press('Escape');
      await openEditModelSheetByName(page, configName);
      const reopenedSheet = editModelSheet(page);

      await expect(reopenedSheet.locator('#modelConfig')).toHaveValue(configName);
      await expect(reopenedSheet.locator('#model')).toHaveValue(
        GOOGLE_AI_STUDIO_DEFAULT_MODEL
      );
      await expect(reopenedSheet.getByTestId('edit-model-provider-display')).toHaveText(
        GOOGLE_AI_STUDIO_NAME
      );
      await expect(reopenedSheet.getByTestId('edit-model-param-key-0')).toHaveValue(
        'temperature'
      );
      await expect(reopenedSheet.getByTestId('edit-model-param-value-0')).toHaveValue('1.0');
    });
  });

  test.describe('Connection Test Error Feedback', () => {
    test('displays error message when Google AI Studio connection test fails', async ({
      page,
    }) => {
      await mockTestConnection(page, { success: false, error: 'Invalid API key' });

      await setupGoogleAIStudio(page);
      await openAddNewModelSheet(page);
      const sheet = editModelSheet(page);

      await fillGoogleModelAndToken(sheet);
      await clickTestAndWaitEnabled(sheet);
      await expect(sheet.getByTestId('edit-model-test-result')).toContainText(
        'Test Failed: Invalid API key'
      );
    });
  });
});
