import { parseImportedManifest, parsePackageSpec } from '@heynixie/screens/import';
import type {
  ImportedInstance,
  ImportedPackage,
  ImportedRevision,
  ImportedWidget,
} from '@heynixie/screens/import';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type {
  LeftOut,
  OpenedPackage,
  OpenedRevision,
  OpenedWidget,
  PickPackageIDs,
  PlannedPublish,
  ScreensPlan,
  V1ScreensSource,
} from './types.ts';

export interface PlanInputs {
  readonly source: Omit<V1ScreensSource, 'widgets' | 'readBlob' | 'packages'>;
  readonly widgets: readonly OpenedWidget[];
  readonly packages: readonly OpenedPackage[];
  readonly pickPackageIDs: PickPackageIDs;

  // when v1 stopped
  readonly endedAtMs: number;
  readonly actorID: string;
}

// What of v1's widgets and packages comes in, and what stays out. A widget comes in when its newest
// revision opens, with every revision and instance of it. The report names a widget by its ID alone,
// because v1 sealed its name.
export function collectScreensPlan(inputs: PlanInputs): ScreensPlan {
  const planned = inputs.widgets.map((opened) => ({ opened, ...pickWidget(opened) }));
  const packages = inputs.packages.map((found) => pickPackage(found, inputs.pickPackageIDs));

  const kept = planned.flatMap((one) =>
    one.widget === null ? [] : [{ opened: one.opened, widget: one.widget, lost: one.lost }],
  );

  const taken = packages.flatMap((one) => (one.added === null ? [] : [one.added]));

  return {
    data: {
      widgets: kept.map((one) => one.widget),
      packages: taken,
      endedAtMs: inputs.endedAtMs,
      actorID: inputs.actorID,
    },
    publishes: kept.flatMap((one) => listPublishes(one)),
    leftOut: [
      ...planned.flatMap((one) => one.leftOut),
      ...packages.flatMap((one) => one.leftOut),
      ...inputs.source.screenNames.map((name) => ({
        what: `the screen ${name}`,
        detail:
          'every session ends with the move. Sign it in again, and ask the assistant to set its layout.',
      })),
      ...inputs.source.savedLayouts.map((layout) => ({
        what: `the layout ${layout.name} of ${layout.deviceName}`,
        detail:
          'a layout goes back only on the screen that it was saved on, and that screen signs in anew. Ask the assistant to make it again.',
      })),
    ],
    imported: countImported(kept, taken.length),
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

  // by revision, the names of the settings that nixie can't keep
  readonly lost: readonly (readonly string[])[];
  readonly leftOut: readonly LeftOut[];
}

function pickWidget(opened: OpenedWidget): PlannedWidget {
  const what = `the widget ${opened.widgetID}`;
  const picked = opened.revisions.map((revision) => pickRevision(revision));
  const lost = picked.map((one) => one.lost);
  const [first, ...later] = picked.map((one) => one.revision);
  const newest = later.at(-1) ?? first;

  if (first === undefined || newest === undefined || newest.body === null) {
    const detail = "its newest revision doesn't open or has no name, so none of it came in";

    return { widget: null, lost, leftOut: [{ what, detail }] };
  }

  const revisions = [first, ...later] as const;
  const instances = opened.instances.map((instance) => pickInstance(instance));
  const kept = instances.filter((instance) => instance !== null);
  const pictures = countPictures(opened.revisions.at(-1));
  const empty = revisions.filter((revision) => revision.body === null).length;
  const newestLost = lost.at(-1) ?? [];
  const olderLost = lost.slice(0, -1).filter((names) => names.length > 0).length;
  const closed = instances.length - kept.length;

  const fileIDs = new Set(
    revisions.flatMap((revision) => (revision.body?.files ?? []).map((file) => file.fileID)),
  );

  const details = [
    pictures === 0
      ? null
      : `it drew ${String(pictures)} of v1's pictures, which stayed out. Give them to it again.`,
    empty === 0
      ? null
      : `${String(empty)} of its older revisions came in empty, because they don't open or have no name`,
    newestLost.length === 0
      ? null
      : `it came in without these settings, which nixie can't keep as v1 had them: ${newestLost.join(', ')}. Ask the assistant to write them again.`,
    olderLost === 0
      ? null
      : `${String(olderLost)} of its older revisions came in without the settings that nixie can't keep`,
    closed === 0 ? null : `${String(closed)} of its instances don't open, so they didn't come in`,
  ];

  return {
    widget: {
      widgetID: opened.widgetID,
      revisions,
      isRetired: opened.isRetired,
      instances: kept,
      contents: new Map([...opened.contents].filter(([fileID]) => fileIDs.has(fileID))),
    },
    lost,
    leftOut: details.flatMap((detail) => (detail === null ? [] : [{ what, detail }])),
  };
}

const named = z.looseObject({ name: z.string(), images: z.array(z.string()).optional() });

interface PlannedRevision {
  readonly revision: ImportedRevision;
  readonly lost: readonly string[];
}

function pickRevision(opened: OpenedRevision): PlannedRevision {
  const atMs = opened.atMs;
  const manifest = named.safeParse(opened.body?.manifest);

  if (opened.body === null || !manifest.success) {
    return { revision: { atMs, body: null }, lost: [] };
  }

  const { name, ...settings } = manifest.data;
  const imported = parseImportedManifest(settings);

  const files = opened.body.files.map((file) => ({
    path: file.path,
    fileID: file.blobID,
    mediaType: file.mediaType,
  }));

  return {
    revision: { atMs, body: { name, manifest: imported.manifest, files } },
    lost: imported.lost,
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

interface PlannedPackage {
  readonly added: ImportedPackage | null;
  readonly leftOut: readonly LeftOut[];
}

function pickPackage(found: OpenedPackage, pickPackageIDs: PickPackageIDs): PlannedPackage {
  const what = `the package ${found.spec}`;
  const spec = parsePackageSpec(found.spec);

  const leave = (reason: string): PlannedPackage => ({
    added: null,
    leftOut: [{ what, detail: `${reason}. Ask the assistant to add it again.` }],
  });

  return match(found)
    .returnType<PlannedPackage>()
    .with({ kind: 'missing' }, () =>
      leave("a file of it in the folder device-packages is gone or can't be read"),
    )
    .with({ kind: 'differs' }, () =>
      leave("its paths or its size aren't the ones that v1 recorded"),
    )
    .with({ kind: 'read' }, (read) =>
      spec === null
        ? leave('its name or its version is not one that nixie takes')
        : {
            added: {
              ...pickPackageIDs(found.spec),
              ...spec,
              publisher: read.publisher,
              integrity: read.integrity,
              atMs: read.atMs,
              files: read.files,
            },
            leftOut: [],
          },
    )
    .exhaustive();
}

interface KeptWidget {
  readonly opened: OpenedWidget;
  readonly widget: ImportedWidget;
  readonly lost: PlannedWidget['lost'];
}

function listPublishes(kept: KeptWidget): PlannedPublish[] {
  const published = kept.opened.publishedRevision;

  if (published === null) {
    return [];
  }

  const index = kept.opened.revisions.findIndex((revision) => revision.revision === published);

  return [
    {
      widgetID: kept.widget.widgetID,
      revision: (kept.widget.revisions[index]?.body ?? null) === null ? null : index + 1,
      lost: kept.lost[index] ?? [],
      isRetired: kept.widget.isRetired,
    },
  ];
}

function countImported(kept: readonly KeptWidget[], packages: number): Map<string, number> {
  const blobs = kept.reduce((sum, one) => sum + countBlobs(one), 0);
  const revisions = kept.reduce((sum, one) => sum + one.widget.revisions.length, 0);
  const instances = kept.reduce((sum, one) => sum + one.widget.instances.length, 0);

  return new Map([
    ['projects', kept.length],
    ['device_widgets', kept.length],
    ['project_revisions', revisions],
    ['project_versions', blobs],
    ['project_blobs', blobs],
    ['widget_instances', instances],
    ['device_packages', packages],
  ]);
}

// The settings of a revision were a file in v1, and came in as the widget's own.
function countBlobs(kept: KeptWidget): number {
  const settings = kept.opened.revisions.flatMap((revision, index) =>
    revision.body === null || kept.widget.revisions[index]?.body === null
      ? []
      : [revision.body.manifestBlobID],
  );

  return new Set([...settings, ...kept.widget.contents.keys()]).size;
}
