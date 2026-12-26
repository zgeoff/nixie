import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ImportRecord } from '@heynixie/events/import';
import { readImportedFile, writeImportedBytes } from '@heynixie/files/import';
import { readImportedImage } from '@heynixie/images/import';
import { mintImportShortIDs } from '@heynixie/kernel/import';
import { WIDGET_TYPE, buildScreensImport } from '@heynixie/screens/import';
import type { ReadTransaction } from '@heynixie/storage';
import type {
  ConversionReport,
  ConversionResult,
  ConversionSession,
  FeatureImporter,
  ImportReport,
  Mismatch,
  Refusal,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import { z } from 'zod';
import { collectRecordMismatches } from './collect-record-mismatches.ts';
import type { StagedEvent } from './collect-record-mismatches.ts';
import { collectScreensAccounts } from './collect-screens-accounts.ts';
import { collectScreensPlan } from './collect-screens-plan.ts';
import { V1_SCREEN_TABLES } from './constants.ts';
import { pickPublishOutcome } from './pick-publish-outcome.ts';
import type { PublishOutcome } from './pick-publish-outcome.ts';
import { readV1Packages } from './read-v1-packages.ts';
import { readV1ScreensSource } from './read-v1-screens-source.ts';
import type {
  HeldPicture,
  OpenedWidget,
  PickPackageIDs,
  PickPictureID,
  PlannedPublish,
  ScreensPlan,
  V1ScreensSource,
} from './types.ts';
import { parseWidgetSettings } from './widgets/parse-widget-settings.ts';
import { readOpenedWidgets } from './widgets/read-opened-widgets.ts';

export interface V1ScreensOptions {
  // the stopped v1's data folder, which holds the files of its packages
  readonly sourceDir: string;
}

// It must run after the import of images, because a widget gets its own copy of each picture that it
// draws. A widget comes in as a draft under its v1 ID, and the conversion publishes it again under
// v2's rules. The report lists each screen and each saved layout, which stay out.
export function v1Screens(options: V1ScreensOptions): FeatureImporter {
  const importer = {
    sourceDir: options.sourceDir,
    pickPackageIDs: createPackageIDs(),
    pickPictureID: createPictureIDs(),
  };

  return {
    name: 'screens',
    tables: Object.keys(V1_SCREEN_TABLES),
    check: (source) => Promise.resolve(readRefusals(importer, source)),
    historyReferences: (source) => readHistoryReferences(importer, source),
    run: (source, target) => runScreensImport(importer, source, target),
    convert: (source, session) => runPublishes(importer, source, session),
    verify: (source, target) => readMismatches(importer, source, target),
  };
}

// v1 gave a package no ID, and the check after the import looks each one up by the ID it took.
function createPackageIDs(): PickPackageIDs {
  const picked = new Map<string, ReturnType<PickPackageIDs>>();

  return (spec) => {
    const ids = picked.get(spec) ?? {
      packageID: crypto.randomUUID(),
      fileID: crypto.randomUUID(),
    };

    picked.set(spec, ids);

    return ids;
  };
}

// The same for a widget's own copy of a picture.
function createPictureIDs(): PickPictureID {
  const picked = new Map<string, string>();

  return (widgetID, pictureID) => {
    const key = JSON.stringify([widgetID, pictureID]);
    const fileID = picked.get(key) ?? crypto.randomUUID();

    picked.set(key, fileID);

    return fileID;
  };
}

interface ScreensImporter {
  readonly sourceDir: string;
  readonly pickPackageIDs: PickPackageIDs;
  readonly pickPictureID: PickPictureID;
}

function readRefusals(importer: ScreensImporter, source: V1Source): readonly Refusal[] {
  try {
    const data = readV1ScreensSource(source);

    const plan = collectScreensPlan({
      source: data,
      widgets: [],
      packages: [],
      pickPackageIDs: importer.pickPackageIDs,
      pictures: new Map(),
      pickPictureID: importer.pickPictureID,
      endedAtMs: 0,
      actorID: '',
    });

    return plan.refusals;
  } catch (error) {
    return [
      {
        code: 'source-damaged',
        detail: `the v1 tables of screens and widgets can't be read: ${error instanceof Error ? error.message : String(error)}. Restore the v1 data from a backup taken by v1, and import again.`,
      },
    ];
  }
}

const copyRow = z.object({ widget_id: z.string(), sequence: z.int() });

// Each record that quotes a widget: the calls that wrote and read it, what a screen showed of it, and
// the taps on it. Forgetting the widget erases them, as it did in v1.
async function readHistoryReferences(
  importer: ScreensImporter,
  source: V1Source,
): ReturnType<NonNullable<FeatureImporter['historyReferences']>> {
  const read = await readPlan(importer, source);

  const widgetIDs = new Set(read.plan.data.widgets.map((widget) => widget.widgetID));

  const rows = z
    .array(copyRow)
    .parse(
      source.all(
        "SELECT project_id AS widget_id, sequence FROM project_copies UNION SELECT i.widget_id, r.sequence FROM records r JOIN widget_instances i ON i.instance_id = json_extract(r.payload, '$.instance') WHERE r.kind IN ('device.region_shown', 'device.page_event')",
      ),
    )
    .filter((row) => widgetIDs.has(row.widget_id));

  return new Map(
    [...Map.groupBy(rows, (row) => row.sequence)].map(([sequence, copies]) => [
      sequence,
      copies.map((copy) => ({
        role: 'copies',
        target: { type: WIDGET_TYPE, id: copy.widget_id },
      })),
    ]),
  );
}

interface ReadPlan {
  readonly data: V1ScreensSource;
  readonly plan: ScreensPlan;
}

// Without a target it plans no picture, for a caller that asks only which widgets come in.
async function readPlan(
  importer: ScreensImporter,
  source: V1Source,
  target: StagedStore | null = null,
): Promise<ReadPlan> {
  const data = readV1ScreensSource(source);

  const widgets = await readOpenedWidgets(data, source.openSealed);
  const packages = await readV1Packages(importer.sourceDir, data.packages);

  const pictures =
    target === null
      ? new Map<string, HeldPicture>()
      : await target.read((tx, log) => readHeldPictures(tx, log, widgets));

  const plan = collectScreensPlan({
    source: data,
    widgets,
    packages,
    pickPackageIDs: importer.pickPackageIDs,
    pictures,
    pickPictureID: importer.pickPictureID,
    endedAtMs: source.head.recordedAtMs,
    actorID: target?.actors.assistantID ?? '',
  });

  return { data, plan };
}

// Each picture that a widget draws, as the import of images brought it.
async function readHeldPictures(
  tx: ReadTransaction,
  log: EventLog,
  widgets: readonly OpenedWidget[],
): Promise<ReadonlyMap<string, HeldPicture>> {
  const pictureIDs = new Set(
    widgets
      .flatMap((widget) => widget.revisions)
      .flatMap((revision) => parseWidgetSettings(revision)?.pictureIDs ?? []),
  );

  const pictures = new Map<string, HeldPicture>();

  for (const pictureID of pictureIDs) {
    const held = await readImportedImage(tx, log, pictureID);

    if (held !== null) {
      pictures.set(pictureID, held);
    }
  }

  return pictures;
}

async function runScreensImport(
  importer: ScreensImporter,
  source: V1Source,
  target: StagedStore,
): Promise<ImportReport> {
  const read = await readPlan(importer, source, target);

  const plan = read.plan;

  await target.write(async (tx, log) => {
    const drafted = buildScreensImport(plan.data, { newID: () => '', newShortID: (kind) => kind });

    const shortIDs = await readShortIDs(tx, log, drafted.records);

    const built = buildScreensImport(plan.data, {
      newID: () => crypto.randomUUID(),
      newShortID: (kind) => shortIDs[kind](),
    });

    const result = await importEvents(tx, log, built.records);

    if (result.kind !== 'imported') {
      throw new Error(
        `the event log refused an imported screens event (${result.reason}): ${result.detail}`,
      );
    }

    for (const content of built.contents) {
      await writeImportedBytes(tx, content.fileID, content.sealed);
    }
  });

  return {
    counts: {
      'screens.widgets': plan.data.widgets.length,
      'screens.revisions': plan.data.widgets.reduce(
        (sum, widget) => sum + widget.revisions.length,
        0,
      ),
      'screens.instances': plan.data.widgets.reduce(
        (sum, widget) => sum + widget.instances.length,
        0,
      ),
      'screens.packages': plan.data.packages.length,
    },
    ...collectScreensAccounts(read.data.rowCounts, plan.imported),
    unseen: plan.leftOut,
  };
}

const SHORT_ID_PREFIXES = { package: 'pkg', file: 'fle' } as const;

// Fresh short IDs, as many as the drafted events ask for by kind.
async function readShortIDs(tx: ReadTransaction, log: EventLog, drafted: readonly ImportRecord[]) {
  const mint = (kind: keyof typeof SHORT_ID_PREFIXES) =>
    mintImportShortIDs(tx, log, {
      prefix: SHORT_ID_PREFIXES[kind],
      count: drafted.filter((record) => record.shortID === kind).length,
      ids: { bytes: (count) => crypto.getRandomValues(new Uint8Array(count)) },
    });

  return { package: await mint('package'), file: await mint('file') };
}

// Publishes each widget that v1 had published, as the assistant did it there. The operation checks the
// page and what it reads, and the rules decide.
async function runPublishes(
  importer: ScreensImporter,
  source: V1Source,
  session: ConversionSession,
): Promise<ConversionReport> {
  const read = await readPlan(importer, source);

  const outcomes: PublishOutcome[] = [];

  for (const publish of read.plan.publishes) {
    const outcome = await writePublish(session, publish);

    outcomes.push(outcome);
  }

  const listItems = (list: PublishOutcome['list']) =>
    outcomes.filter((outcome) => outcome.list === list).map((outcome) => outcome.item);

  return {
    applied: listItems('applied'),
    pending: listItems('pending'),
    unrepresentable: listItems('unrepresentable'),
  };
}

async function writePublish(
  session: ConversionSession,
  publish: PlannedPublish,
): Promise<PublishOutcome> {
  const issue = pickPublishIssue(publish);

  if (issue !== null) {
    return {
      list: 'unrepresentable',
      item: {
        what: `the widget ${publish.widgetID}`,
        detail: `it came in as a draft, not published: ${issue}`,
      },
    };
  }

  const result: ConversionResult = await session.act('assistant', 'screens.publish-widget', {
    widgetID: publish.widgetID,
    revision: publish.revision,
  });

  return pickPublishOutcome(publish.widgetID, result);
}

function pickPublishIssue(publish: PlannedPublish): string | null {
  if (publish.isRetired) {
    return 'it is retired, so publish it once you bring it back';
  }

  if (publish.revision === null) {
    return "the revision that v1 published didn't come in";
  }

  return publish.lost.length === 0
    ? null
    : `nixie can't keep these settings of it as v1 had them: ${publish.lost.join(', ')}. Ask the assistant to write them again and publish it`;
}

async function readMismatches(
  importer: ScreensImporter,
  source: V1Source,
  target: StagedStore,
): Promise<readonly Mismatch[]> {
  const read = await readPlan(importer, source, target);

  const expected = buildScreensImport(read.plan.data, {
    newID: () => 'verify',
    newShortID: (kind) => kind,
  });

  // The bytes and the key of a file are checked together, below.
  const records = expected.records.filter((record) => record.kind.startsWith('screens.'));

  return target.read(async (tx, log) => {
    const mismatches: Mismatch[] = [];

    for (const [id, wanted] of Map.groupBy(records, (record) => record.subject.id)) {
      for (const [type, sameType] of Map.groupBy(wanted, (record) => record.subject.type)) {
        const staged = await readStaged(tx, log, { type, id });

        mismatches.push(...collectRecordMismatches(`${type} ${id}`, sameType, staged));
      }
    }

    for (const file of expected.contents) {
      const held = await readImportedFile(tx, log, file.fileID);

      if (!Bun.deepEquals(held?.bytes, file.bytes)) {
        mismatches.push({
          what: `the file ${file.fileID} of a widget or a package`,
          detail: 'its copy differs from the bytes that v1 held',
        });
      }
    }

    return mismatches;
  });
}

const EVENTS_PER_SUBJECT = 10_000;

async function readStaged(
  tx: ReadTransaction,
  log: EventLog,
  subject: ImportRecord['subject'],
): Promise<StagedEvent[]> {
  const events = await log.read(tx, { subject, limit: EVENTS_PER_SUBJECT });

  const staged: StagedEvent[] = [];

  // The conversion ran since, and its own events are new.
  for (const event of events.filter((one) => one.origin === 'imported')) {
    const payload = await log.readPayload(tx, event.eventID);

    staged.push({
      kind: event.kind,
      atMs: event.atMs,
      actorID: event.actorID,
      references: event.references,
      clear: event.clear,
      payload: payload.kind === 'present' ? payload.payload : null,
    });
  }

  return staged;
}
