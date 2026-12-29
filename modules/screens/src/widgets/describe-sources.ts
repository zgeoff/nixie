import type { DescriptionField } from '@heynixie/kernel';
import type { WidgetManifest } from './constants.ts';
import { pickSourceWithin } from './pick-source-within.ts';

// A line of a card for each address that a page fetches, with how often.
export function describeSources(
  manifests: readonly Pick<WidgetManifest, 'sources'>[],
): readonly DescriptionField[] {
  return manifests.flatMap((manifest) =>
    (manifest.sources ?? []).map((source) => {
      const within = pickSourceWithin(new URL(source.url), source.within);

      const frequency =
        source.refreshMinutes === undefined
          ? 'once'
          : `every ${String(source.refreshMinutes)} minutes`;

      return {
        label: 'Fetches',
        value:
          within === undefined
            ? `${source.url}, ${frequency}`
            : `${source.url} within ${within}, ${frequency}`,
      };
    }),
  );
}
