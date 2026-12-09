/**
 * API_BASE_URL is resolved once at module load from NODE_ENV, so each case
 * re-requires lib/api inside jest.isolateModules with NODE_ENV set beforehand.
 */

type ApiModule = typeof import('@/lib/api');

const originalNodeEnv = process.env.NODE_ENV;
const originalFetch = global.fetch;

function loadApiWithNodeEnv(nodeEnv: string): ApiModule {
  (process.env as Record<string, string>).NODE_ENV = nodeEnv;
  let api: ApiModule | undefined;
  jest.isolateModules(() => {
    api = require('@/lib/api') as ApiModule;
  });
  if (!api) {
    throw new Error('Failed to load lib/api');
  }
  return api;
}

describe('API base URL resolution', () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ bundles: [] }),
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalNodeEnv === undefined) {
      delete (process.env as Record<string, string | undefined>).NODE_ENV;
    } else {
      (process.env as Record<string, string>).NODE_ENV = originalNodeEnv;
    }
    jest.restoreAllMocks();
  });

  it('uses same-origin relative URLs in production builds', async () => {
    const api = loadApiWithNodeEnv('production');

    await api.fetchBundles();

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/bundles',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('uses localhost:8000 in development', async () => {
    const api = loadApiWithNodeEnv('development');

    await api.fetchBundles();

    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:8000/api/bundles',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('uses localhost:8000 in test', async () => {
    const api = loadApiWithNodeEnv('test');

    await api.fetchBundles();

    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:8000/api/bundles',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('shows the current origin in connection errors in production', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    global.fetch = jest
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch')) as unknown as typeof fetch;
    const api = loadApiWithNodeEnv('production');

    await expect(api.fetchBundles()).rejects.toThrow(
      `Cannot connect to API server at ${window.location.origin}. Please ensure the backend is running.`
    );
  });
});
