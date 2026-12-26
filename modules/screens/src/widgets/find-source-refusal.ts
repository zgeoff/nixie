import type { ScreensOptions } from '../types.ts';
import type { WidgetManifest } from './constants.ts';

export interface SourceRefusal {
  readonly kind: 'has-secret' | 'private-site';

  // The rest of the address may be the secret, so nothing repeats it.
  readonly site: string;
}

// Why no page may fetch what the manifest declares, or null: the first address that holds a secret, or
// else the first that is no site on the internet.
export function findSourceRefusal(
  manifest: Pick<WidgetManifest, 'sources'>,
  options: Pick<ScreensOptions, 'scanText' | 'isPublicSite'>,
): SourceRefusal | null {
  const sources = (manifest.sources ?? []).map((source) => ({
    url: source.url,
    site: new URL(source.url).origin,
  }));

  const secret = sources.find(
    (source) => options.scanText(source.url, { shapes: true, isAddress: true }) !== null,
  );

  if (secret !== undefined) {
    return { kind: 'has-secret', site: secret.site };
  }

  const inside = sources.find((source) => !options.isPublicSite(source.site));

  return inside === undefined ? null : { kind: 'private-site', site: inside.site };
}
