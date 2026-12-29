import type { ScreensOptions } from '../types.ts';
import type { WidgetManifest } from './constants.ts';

export interface SourceRefusal {
  readonly kind: 'has-secret';

  // The rest of the address may be the secret, so nothing repeats it.
  readonly site: string;
}

// The first source address that holds a secret, if there is one.
export function findSourceRefusal(
  manifest: Pick<WidgetManifest, 'sources'>,
  options: Pick<ScreensOptions, 'scanText'>,
): SourceRefusal | null {
  const secret = (manifest.sources ?? []).find(
    (source) => options.scanText(source.url, { isAddress: true }) !== null,
  );

  return secret === undefined ? null : { kind: 'has-secret', site: new URL(secret.url).origin };
}
