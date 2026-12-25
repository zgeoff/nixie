import { readInstances } from '../state/read-instances.ts';
import type { Instance } from '../state/read-instances.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import type { WidgetManifest } from '../widgets/constants.ts';
import { readRevision } from '../widgets/read-revision.ts';
import { readSavedLayouts } from './read-saved-layouts.ts';
import type { SavedLayout } from './read-saved-layouts.ts';

export interface RestoredLayout {
  readonly layout: SavedLayout;

  // the instances that can still show, by the region they go in
  readonly instances: ReadonlyMap<string, Instance>;
  readonly manifests: readonly WidgetManifest[];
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

  const found = await readInstances(tx, {
    instanceIDs: layout.instances.flatMap((entry) => entry.instanceID ?? []),
  });

  const instances = new Map<string, Instance>();

  const manifests: WidgetManifest[] = [];

  for (const entry of layout.instances) {
    const instance = found.find((one) => one.instanceID === entry.instanceID);

    const revision =
      instance === undefined || instance.isRetired
        ? null
        : await readRevision(tx, parts.versions, instance.widgetID, instance.revision);

    if (instance !== undefined && revision !== null && !revision.isRetired) {
      instances.set(entry.regionID, instance);
      manifests.push(revision.body.manifest);
    }
  }

  return { layout, instances, manifests };
}
