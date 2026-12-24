import type { ScreensOptions } from '../types.ts';
import type { WidgetManifest } from './constants.ts';

// The first address in the manifest that holds a secret, or null. It reads the address that nixie asks
// for, as the manifest keeps it.
export function findSecretSource(
  manifest: Pick<WidgetManifest, 'sources'>,
  scanText: ScreensOptions['scanText'],
): string | null {
  const found = (manifest.sources ?? []).find(
    (source) => scanText(source.url, { shapes: true, isAddress: true }) !== null,
  );

  return found?.url ?? null;
}
