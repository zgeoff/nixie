import type { Log } from '@heynixie/log/records';
import { readRegionState } from './read-region-state';
import type { SavedLayout } from './read-saved-layouts';

export async function readLayoutBindings(
  log: Pick<Log, 'writer' | 'deploymentKey'>,
  layout: SavedLayout | undefined,
  nowMs: number,
) {
  if (!layout) {
    return [];
  }

  const regions = await Promise.all(
    layout.regions.map(async (region) => {
      const shown = await readRegionState(log, region.shownSequence, nowMs);

      if (
        !shown ||
        shown.sequence !== region.shownSequence ||
        shown.content.kind !== 'html' ||
        !shown.content.widget
      ) {
        return null;
      }

      const widget = shown.content.widget;
      const hosts = (shown.content.fetches ?? []).map((source) => new URL(source.url).host);

      return { region: region.region, instance: widget.instance, revision: widget.revision, hosts };
    }),
  );

  return regions.filter((item) => item !== null);
}
