import type { Bundle, BundleTest } from '@/lib/api';

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Find a benchmark test in loaded bundles by display name and dataset id
 * (matches query params from ViewBundleDetailsSheet "Learn More" link).
 */
export function findTestInBundles(
  bundles: Bundle[],
  testName: string,
  datasetId: string,
): BundleTest | undefined {
  const decodedName = safeDecodeURIComponent(testName);
  const decodedDatasetId = safeDecodeURIComponent(datasetId);

  for (const bundle of bundles) {
    for (const test of bundle.tests) {
      const nameMatches = test.name === testName || test.name === decodedName;
      const datasetMatches =
        test.dataset?.id === datasetId || test.dataset?.id === decodedDatasetId;
      if (nameMatches && datasetMatches) {
        return test;
      }
    }
  }

  return undefined;
}
