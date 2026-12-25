import type { DescriptionField } from '@heynixie/kernel';
import type { WidgetManifest } from './constants.ts';

// A line of a card for each address that a page fetches, with how often.
export function describeSources(
  manifests: readonly Pick<WidgetManifest, 'sources'>[],
): readonly DescriptionField[] {
  return manifests.flatMap((manifest) =>
    (manifest.sources ?? []).map((source) => ({
      label: 'Fetches',
      value:
        source.refreshMinutes === undefined
          ? `${source.url}, once`
          : `${source.url}, every ${String(source.refreshMinutes)} minutes`,
    })),
  );
}
