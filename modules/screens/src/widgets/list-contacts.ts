import type { WidgetManifest } from './constants.ts';

// Each site that the page of a widget fetches from, once.
export function listContacts(manifests: readonly Pick<WidgetManifest, 'sources'>[]): string[] {
  const origins = manifests.flatMap((manifest) =>
    (manifest.sources ?? []).map((source) => new URL(source.url).origin),
  );

  return [...new Set(origins)];
}
