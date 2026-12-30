import { render, screen } from '@testing-library/react';
import History from '@/app/history/page';
import {
  fetchBenchmarkRuns,
  fetchBenchmarkRunTestBundles,
} from '@/lib/api';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    fetchBenchmarkRuns: jest.fn(),
    fetchBenchmarkRunTestBundles: jest.fn(),
  };
});

const mockFetchBenchmarkRuns = fetchBenchmarkRuns as jest.MockedFunction<
  typeof fetchBenchmarkRuns
>;
const mockFetchBenchmarkRunTestBundles =
  fetchBenchmarkRunTestBundles as jest.MockedFunction<
    typeof fetchBenchmarkRunTestBundles
  >;

const sampleRuns = [
  {
    id: 1,
    name: 'First Run',
    status: 'completed',
    endpoint_type: 'LLM_Provider',
    start_time: '2026-12-17T10:00:00Z',
    end_time: '2026-12-17T10:05:00Z',
  },
];

describe('History page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFetchBenchmarkRuns.mockResolvedValue(sampleRuns);
    mockFetchBenchmarkRunTestBundles.mockResolvedValue([]);
  });

  it('shows run names as plain text without inline rename', async () => {
    render(<History />);

    expect(await screen.findByText('First Run')).toBeInTheDocument();
    expect(screen.queryByLabelText('Edit test run name')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'First Run' })).not.toBeInTheDocument();
  });

  it('maps backend status "retry" to "Retrying Test Cases" (MOON-563)', async () => {
    mockFetchBenchmarkRuns.mockResolvedValue([
      { ...sampleRuns[0], id: 2, name: 'Retrying Run', status: 'retry' },
    ]);

    render(<History />);

    expect(await screen.findByText('Retrying Test Cases')).toBeInTheDocument();
  });
});
