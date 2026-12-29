import type { SavedRegion } from '../events/constants.ts';
import { readInstances } from '../state/read-instances.ts';
import type { Instance } from '../state/read-instances.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import type { WidgetManifest } from '../widgets/constants.ts';
import { readRevision } from '../widgets/read-revision.ts';
import { readSavedLayouts } from './read-saved-layouts.ts';
import type { SavedLayout } from './read-saved-layouts.ts';

interface RestoredContent {
  readonly instance: Instance;
  readonly manifest: WidgetManifest;
  readonly endsAtMs: number | null;
  readonly waitsMs?: number | undefined;
}

interface RestoredRegion extends RestoredContent {
  // what shows again once that has ended, the next one first
  readonly covered: readonly RestoredContent[];
}

export interface RestoredLayout {
  readonly layout: SavedLayout;

  // what can still show, by the region it goes in
  readonly regions: ReadonlyMap<string, RestoredRegion>;

  // every page that can still show, the covered ones too
  readonly contents: readonly RestoredContent[];
}

interface WantedLayout {
  readonly screenID: string;
  readonly layoutID: string;
}

// A saved layout with what of it can come back now, or null when that screen has no such layout.
export async function readRestoredLayout(
  tx: ScreensRead,
  parts: Pick<ScreensParts, 'versions'>,
  wanted: WantedLayout,
): Promise<RestoredLayout | null> {
  const layouts = await readSavedLayouts(tx, wanted.screenID);

  const layout = layouts.find((one) => one.layoutID === wanted.layoutID);

  if (layout === undefined) {
    return null;
  }

  const regions = new Map<string, RestoredRegion>();

  const contents: RestoredContent[] = [];

  for (const saved of layout.instances) {
    const [top] = await readContents(tx, parts, [saved]);

    if (top !== undefined) {
      const covered = await readContents(tx, parts, saved.covered);

      regions.set(saved.regionID, { ...top, covered });
      contents.push(top, ...covered);
    }
  }

  return { layout, regions, contents };
}

// Leaves out what has ended, and what was retired or forgotten.
async function readContents(
  tx: ScreensRead,
  parts: Pick<ScreensParts, 'versions'>,
  saved: readonly Pick<SavedRegion, 'instanceID' | 'endsAtMs' | 'waitsMs'>[],
): Promise<readonly RestoredContent[]> {
  const running = saved.filter((one) => one.endsAtMs === null || one.endsAtMs > tx.nowMs);

  const instances = await readInstances(tx, {
    instanceIDs: running.flatMap((one) => one.instanceID ?? []),
  });

  const contents: RestoredContent[] = [];

  for (const one of running) {
    const instance = instances.find((entry) => entry.instanceID === one.instanceID);

    const revision =
      instance === undefined || instance.isRetired
        ? null
        : await readRevision(tx, parts.versions, instance.widgetID, instance.revision);

    if (instance !== undefined && revision !== null && !revision.isRetired) {
      contents.push({
        instance,
        manifest: revision.body.manifest,
        endsAtMs: one.endsAtMs,
        waitsMs: one.waitsMs,
      });
    }
  }

  return contents;
}
