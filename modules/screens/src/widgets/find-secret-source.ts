import type { ScreensOptions } from '../types.ts';
import type { WidgetManifest } from './constants.ts';

// The site of the first address in the manifest that holds a secret, or null. The rest of the address
// may be the secret, so nothing repeats it.
export function findSecretSource(
  manifest: Pick<WidgetManifest, 'sources'>,
  scanText: ScreensOptions['scanText'],
): string | null {
  const found = (manifest.sources ?? []).find(
    (source) => scanText(source.url, { shapes: true, isAddress: true }) !== null,
  );

  return found === undefined ? null : new URL(found.url).origin;
}
