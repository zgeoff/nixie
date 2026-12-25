import { background } from '@heynixie/screen-page';
import { parseImportedManifest } from '@heynixie/screens/import';
import type {
  ImportedInstance,
  ImportedLayout,
  ImportedRevision,
  ImportedScreen,
  ImportedWidget,
} from '@heynixie/screens/import';
import { z } from 'zod';
import type {
  LeftOut,
  OpenedRevision,
  OpenedWidget,
  PlannedPublish,
  ScreensPlan,
  V1Layout,
  V1Region,
  V1ScreensSource,
} from './types.ts';

export interface PlanInputs {
  readonly source: Omit<V1ScreensSource, 'widgets' | 'blobs'>;
  readonly widgets: readonly OpenedWidget[];

  // when v1 stopped
  readonly endedAtMs: number;
  readonly actorID: string;
}

// What of v1's widgets and layouts comes in, and what stays out. A widget comes in when its newest
// revision opens, with every revision and instance of it. A layout comes in with the widgets it showed.
export function collectScreensPlan(inputs: PlanInputs): ScreensPlan {
  const leftOut: LeftOut[] = [];
  const widgets: ImportedWidget[] = [];
  const publishes: PlannedPublish[] = [];

  for (const opened of inputs.widgets) {
    const planned = pickWidget(opened);

    leftOut.push(...planned.leftOut);

    if (planned.widget !== null) {
      widgets.push(planned.widget);
      publishes.push(...listPublishes(opened, planned.widget));
    }
  }

  const instanceIDs = new Set(
    widgets.flatMap((widget) => widget.instances.map((instance) => instance.instanceID)),
  );

  const layouts = inputs.source.layouts.map((layout) =>
    pickLayout(inputs.source, layout, instanceIDs),
  );

  leftOut.push(
    ...layouts.flatMap((planned) => planned.leftOut),
    ...inputs.source.packages.map((spec) => ({
      what: `the package ${spec}`,
      detail: 'v1 kept its files outside its database. Ask the assistant to add it again.',
    })),
  );

  const placed = layouts.flatMap((planned) =>
    planned.layout === null ? [] : [{ from: planned.from, layout: planned.layout }],
  );

  return {
    data: {
      widgets,
      screens: groupScreens(placed, inputs.endedAtMs),
      endedAtMs: inputs.endedAtMs,
      actorID: inputs.actorID,
    },
    publishes,
    leftOut,
    imported: countImported(widgets, placed),
    refusals:
      inputs.source.erasingProjects === 0
        ? []
        : [
            {
              code: 'widget-forget-unfinished',
              detail:
                'v1 is part-way through forgetting a widget. Start v1, let it finish, stop it, and import again.',
            },
          ],
  };
}

interface PlannedWidget {
  readonly widget: ImportedWidget | null;
  readonly leftOut: readonly LeftOut[];
}

function pickWidget(opened: OpenedWidget): PlannedWidget {
  const [first, ...later] = opened.revisions.map((revision) => pickRevision(revision));
  const newest = later.at(-1) ?? first;
  const what = `the widget ${newest?.body?.name ?? opened.widgetID}`;

  if (first === undefined || newest === undefined || newest.body === null) {
    return {
      widget: null,
      leftOut: [{ what, detail: "its newest revision doesn't open, so none of it came in" }],
    };
  }

  const instances = opened.instances.map((instance) => pickInstance(instance));
  const kept = instances.filter((instance) => instance !== null);
  const pictures = countPictures(opened.revisions.at(-1));

  return {
    widget: {
      widgetID: opened.widgetID,
      revisions: [first, ...later],
      isRetired: opened.isRetired,
      instances: kept,
      contents: opened.contents,
    },
    leftOut: [
      ...(pictures === 0
        ? []
        : [
            {
              what,
              detail: `it drew ${String(pictures)} of v1's pictures, which came in without the widget. Give them to it again.`,
            },
          ]),
      ...(kept.length === instances.length
        ? []
        : [
            {
              what,
              detail: `${String(instances.length - kept.length)} of its instances don't open, so they didn't come in`,
            },
          ]),
    ],
  };
}

const named = z.looseObject({ name: z.string(), images: z.array(z.string()).optional() });

function pickRevision(revision: OpenedRevision): ImportedRevision {
  const name = named.safeParse(revision.body?.manifest);

  if (revision.body === null || !name.success) {
    return { atMs: revision.atMs, body: null };
  }

  const { name: _name, ...settings } = name.data;
  const manifest = parseImportedManifest(settings);

  return {
    atMs: revision.atMs,
    body:
      manifest === null
        ? null
        : {
            name: name.data.name,
            manifest,
            files: revision.body.files.map((file) => ({
              path: file.path,
              fileID: file.blobID,
              mediaType: file.mediaType,
            })),
          },
  };
}

const instanceState = z.object({
  name: z.string(),
  inputs: z.record(z.string(), z.json()),
});

function pickInstance(instance: OpenedWidget['instances'][number]): ImportedInstance | null {
  const state = instanceState.safeParse(instance.state);

  return state.success
    ? { ...state.data, instanceID: instance.instanceID, isRetired: instance.isRetired }
    : null;
}

function countPictures(revision: OpenedRevision | undefined): number {
  const manifest = named.safeParse(revision?.body?.manifest);

  return manifest.success ? (manifest.data.images ?? []).length : 0;
}

function listPublishes(opened: OpenedWidget, widget: ImportedWidget): PlannedPublish[] {
  if (opened.publishedRevision === null) {
    return [];
  }

  const index = opened.revisions.findIndex(
    (revision) => revision.revision === opened.publishedRevision,
  );

  return [
    {
      widgetID: widget.widgetID,
      name: widget.revisions.at(-1)?.body?.name ?? widget.widgetID,
      revision: (widget.revisions[index]?.body ?? null) === null ? null : index + 1,
      isRetired: widget.isRetired,
    },
  ];
}

const layoutRegion = z.object({
  name: z.string(),
  column: z.int(),
  row: z.int(),
  columnSpan: z.int(),
  rowSpan: z.int(),
  background: z
    .unknown()
    .optional()
    .transform((value) => background.safeParse(value).data ?? null),
});

const layoutGrid = z.object({
  columns: z.array(z.string()),
  rows: z.array(z.string()),
  regions: z.array(layoutRegion),
});

const layoutSet = z.object({ layout: layoutGrid });

interface PlannedLayout {
  readonly from: V1Layout;
  readonly layout: ImportedLayout | null;
  readonly leftOut: readonly LeftOut[];
}

function pickLayout(
  source: PlanInputs['source'],
  from: V1Layout,
  instanceIDs: ReadonlySet<string>,
): PlannedLayout {
  const device = source.deviceNames.get(from.deviceID) ?? from.deviceID;
  const name = from.saved === null ? device : `${from.saved.name} (${device})`;
  const what = `the layout ${name}`;
  const set = layoutSet.safeParse(source.records.get(from.sequence)?.payload);

  if (!set.success) {
    // v1 kept the row of a layout that was cleared
    return {
      from,
      layout: null,
      leftOut: from.saved === null ? [] : [{ what, detail: 'v1 no longer describes it' }],
    };
  }

  const layoutID = from.saved?.savedID ?? from.deviceID;

  const regions = set.data.layout.regions.map((region, index) => {
    const { name: label, ...place } = region;
    const shown = from.regions.find((one) => one.region === label);

    return {
      grid: { regionID: `${layoutID}/${String(index)}`, region: label, ...place },
      isBlank: shown === undefined,
      instanceID: shown === undefined ? null : pickInstanceID(source, shown, instanceIDs),
    };
  });

  const emptied = regions.filter((region) => !region.isBlank && region.instanceID === null);

  return {
    from,
    layout: {
      layoutID,
      name,
      savedAtMs: from.atMs,
      grid: {
        columns: set.data.layout.columns,
        rows: set.data.layout.rows,
        regions: regions.map((region) => region.grid),
      },
      regions: regions.map((region) => ({
        regionID: region.grid.regionID,
        instanceID: region.instanceID,
      })),
    },
    leftOut:
      emptied.length === 0
        ? []
        : [
            {
              what,
              detail: `empty regions: ${emptied.map((region) => region.grid.region).join(', ')}. A layout holds widgets alone, and these showed something else, or a widget that didn't come in.`,
            },
          ],
  };
}

// A region that shows an instance until something else is put there. One with a time ends by itself.
const regionShown = z.object({ instance: z.string(), until: z.null() });

function pickInstanceID(
  source: PlanInputs['source'],
  region: V1Region,
  instanceIDs: ReadonlySet<string>,
): string | null {
  const shown = regionShown.safeParse(source.records.get(region.sequence)?.payload);

  return shown.success && instanceIDs.has(shown.data.instance) ? shown.data.instance : null;
}

interface PlacedLayout {
  readonly from: V1Layout;
  readonly layout: ImportedLayout;
}

function groupScreens(placed: readonly PlacedLayout[], endedAtMs: number): ImportedScreen[] {
  return [...Map.groupBy(placed, (one) => one.from.deviceID)].map(([screenID, layouts]) => ({
    screenID,
    atMs: endedAtMs,
    layouts: layouts.map((one) => one.layout),
  }));
}

function countImported(
  widgets: readonly ImportedWidget[],
  placed: readonly PlacedLayout[],
): Map<string, number> {
  const shown = placed.filter((one) => one.from.saved === null);
  const blobs = widgets.reduce((sum, widget) => sum + widget.contents.size, 0);
  const revisions = widgets.reduce((sum, widget) => sum + widget.revisions.length, 0);
  const instances = widgets.reduce((sum, widget) => sum + widget.instances.length, 0);

  return new Map([
    ['projects', widgets.length],
    ['device_widgets', widgets.length],
    ['project_revisions', revisions],
    ['project_versions', blobs],
    ['project_blobs', blobs],
    ['widget_instances', instances],
    ['devices', new Set(placed.map((one) => one.from.deviceID)).size],
    ['device_layouts', shown.length],
    ['device_saved_layouts', placed.length - shown.length],
    [
      'device_regions',
      shown.reduce(
        (sum, one) =>
          sum + one.layout.regions.filter((region) => region.instanceID !== null).length,
        0,
      ),
    ],
  ]);
}
