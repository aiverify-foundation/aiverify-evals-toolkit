import userEvent from '@testing-library/user-event';
import { within } from '@testing-library/react';
import { render, screen } from '@/tests/utils/test-utils';
import SelectAppOrModelCard from '@/app/benchmark/components/SelectAppOrModelCard';
import type { Provider, ModelConfig, ModelApp, Config } from '@/app/benchmark/types/modelSelection';
import { createTestStore } from '@/tests/utils/test-utils';
import {
  AWS_BEDROCK_API_APP_NAME,
  encodeCustomAppProviderId,
} from '@/app/benchmark/constants/customAppConfig';
import { FeatureFlagNames } from '@/lib/featureFlags';

const mockIsEnabled = jest.fn((_name: string) => false);
jest.mock('@/hooks/useFeatureFlags', () => ({
  useFeatureFlags: () => ({
    flags: {},
    loading: false,
    error: null,
    isEnabled: mockIsEnabled,
  }),
}));

/** Minimal fixtures for standard provider/model props (production uses API data). */
const testProviders: Provider[] = [
  {
    id: '1',
    name: 'Test Provider',
    type: 'provider',
    defaultModel: 'gpt-4',
    modelTextboxExplanation: 'Example',
    configPairs: [{ key: 'timeout', value: '30' }],
    modelToken: 'model',
    system_name: 'test_provider',
  },
];

const testModels: ModelConfig[] = [
  {
    id: '10',
    name: 'Test Model',
    modelname: 'gpt-4',
    provider: '1',
    modelConfigId: '20',
  },
];

const testCustomApps: ModelApp[] = [
  { id: '2', name: 'Custom API App', type: 'custom' },
];

const testConfigs: Config[] = [
  {
    id: '100',
    name: 'Default Config',
    connector: '2',
    configPairs: [],
    apiKeyConfigured: false,
  },
];

describe('SelectAppOrModelCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsEnabled.mockReturnValue(false);
  });

  describe('Initial Page Load Display', () => {
    it('Scenario: GIVEN as a user WHEN load Standard Provider Side Sheet THEN display a card that displays the following. Display "Select App or Model Under Test" AND "confirm the details of the app or model to be tested." AND Display a Combobox', () => {
      // Create test store with initial state
      const store = createTestStore({
        modelSelection: {
          selectedProvider: '',
          selectedModel: '',
          selectedConfig: '',
          isConfigValid: false,
          isTestNameValid: false,
          testName: '',
          benchmarkLlmProviderId: null,
          benchmarkLlmProviderModelId: null,
          benchmarkLlmProviderModelConfigId: null,
          benchmarkCustomAppId: null,
          benchmarkCustomAppConfigId: null,
        },
      });

      // Render component with all required props
      render(
        <SelectAppOrModelCard
          providers={testProviders}
          models={testModels}
          custom_connectors={testCustomApps}
          configs={testConfigs}
        />,
        {
          store,
        }
      );

      // THEN display a card that displays the following:
      // Display "Select App or Model Under Test"
      const cardTitle = screen.getByTestId('card-title');
      expect(cardTitle).toBeInTheDocument();
      expect(cardTitle).toHaveTextContent('Select App or Model Under Test');

      // AND "confirm the details of the app or model to be tested."
      const cardDescription = screen.getByTestId('card-description');
      expect(cardDescription).toBeInTheDocument();
      expect(cardDescription).toHaveTextContent('Confirm the details of the app or model to be tested.');

      // AND Display a Combobox
      const providerCombobox = screen.getByTestId('provider-combobox-trigger');
      expect(providerCombobox).toBeInTheDocument();
      expect(providerCombobox).toHaveTextContent('Select provider...');
    });
  });

  describe('Provider dropdown grouping', () => {
    beforeEach(() => {
      global.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
      Element.prototype.scrollIntoView = jest.fn();
    });

    const bedrockProviderId = encodeCustomAppProviderId(99);
    const genericCustomId = encodeCustomAppProviderId(2);

    const connectorsWithBedrock: ModelApp[] = [
      { id: bedrockProviderId, name: AWS_BEDROCK_API_APP_NAME, type: 'custom' },
      { id: genericCustomId, name: 'Custom API App', type: 'custom' },
    ];

    it('lists AWS Bedrock API Connector under Model Providers and other custom apps under Application Connectors', async () => {
      const user = userEvent.setup();
      const store = createTestStore({
        modelSelection: {
          selectedProvider: '',
          selectedModel: '',
          selectedConfig: '',
          isConfigValid: false,
          isTestNameValid: false,
          testName: '',
          benchmarkLlmProviderId: null,
          benchmarkLlmProviderModelId: null,
          benchmarkLlmProviderModelConfigId: null,
          benchmarkCustomAppId: null,
          benchmarkCustomAppConfigId: null,
        },
      });

      render(
        <SelectAppOrModelCard
          providers={testProviders}
          models={testModels}
          custom_connectors={connectorsWithBedrock}
          configs={testConfigs}
        />,
        { store }
      );

      await user.click(screen.getByTestId('provider-combobox-trigger'));

      const modelGroup = screen.getByTestId('model-providers-group');
      const appGroup = screen.getByTestId('custom-applications-group');

      expect(within(modelGroup).getByText(AWS_BEDROCK_API_APP_NAME)).toBeInTheDocument();
      expect(within(modelGroup).getByText('Test Provider')).toBeInTheDocument();
      expect(within(modelGroup).queryByText('Custom API App')).not.toBeInTheDocument();

      expect(within(appGroup).getByText('Custom API App')).toBeInTheDocument();
      expect(within(appGroup).queryByText(AWS_BEDROCK_API_APP_NAME)).not.toBeInTheDocument();
    });

    it('renders "View More Model Providers" when AIVET_DEC2026_MOON869 is enabled', async () => {
      mockIsEnabled.mockImplementation(
        (name: string) => name === FeatureFlagNames.AIVET_DEC2026_MOON869
      );
      const user = userEvent.setup();
      const fourProviders: Provider[] = [1, 2, 3, 4].map((n) => ({
        id: String(n),
        name: `Provider ${n}`,
        type: 'provider',
        defaultModel: 'gpt-4',
        modelTextboxExplanation: 'Example',
        configPairs: [],
        modelToken: 'model',
        system_name: `provider_${n}`,
      }));

      render(
        <SelectAppOrModelCard
          providers={fourProviders}
          models={testModels}
          custom_connectors={[]}
          configs={[]}
        />
      );

      await user.click(screen.getByTestId('provider-combobox-trigger'));

      expect(screen.getByTestId('view-all-standard-providers')).toHaveTextContent(
        'View More Model Providers (1)'
      );
    });

    it('renders "View All Standard Providers" when AIVET_DEC2026_MOON869 is disabled', async () => {
      mockIsEnabled.mockReturnValue(false);
      const user = userEvent.setup();
      const fourProviders: Provider[] = [1, 2, 3, 4].map((n) => ({
        id: String(n),
        name: `Provider ${n}`,
        type: 'provider',
        defaultModel: 'gpt-4',
        modelTextboxExplanation: 'Example',
        configPairs: [],
        modelToken: 'model',
        system_name: `provider_${n}`,
      }));

      render(
        <SelectAppOrModelCard
          providers={fourProviders}
          models={testModels}
          custom_connectors={[]}
          configs={[]}
        />
      );

      await user.click(screen.getByTestId('provider-combobox-trigger'));

      expect(screen.getByTestId('view-all-standard-providers')).toHaveTextContent(
        'View All Standard Providers (1)'
      );
    });
  });
});
