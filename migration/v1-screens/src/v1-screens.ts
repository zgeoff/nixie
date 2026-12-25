import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ImportRecord } from '@heynixie/events/import';
import { readImportedFile, writeImportedBytes } from '@heynixie/files/import';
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
import { readOpenedWidgets } from './read-opened-widgets.ts';
import { readV1ScreensSource } from './read-v1-screens-source.ts';
import type { PlannedPublish, ScreensPlan, V1ScreensSource } from './types.ts';

// Imports v1's widgets, with every revision, file and instance, and the layouts of its screens. Each
// widget keeps its ID. It comes in as a draft, and the conversion publishes it again under v2's rules.
// Each screen signs in again, and takes a layout of the old one.
export function v1Screens(): FeatureImporter {
  return {
    name: 'screens',
    tables: Object.keys(V1_SCREEN_TABLES),
    check: (source) => Promise.resolve(readRefusals(source)),
    historyReferences: (source) => readHistoryReferences(source),
    run: (source, target) => runScreensImport(source, target),
    convert: (source, session) => runPublishes(source, session),
    verify: (source, target) => readMismatches(source, target),
  };
}

function readRefusals(source: V1Source): readonly Refusal[] {
  try {
    const data = readV1ScreensSource(source);

    return collectScreensPlan({ source: data, widgets: [], endedAtMs: 0, actorID: '' }).refusals;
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
  source: V1Source,
): ReturnType<NonNullable<FeatureImporter['historyReferences']>> {
  const read = await readPlan(source, '');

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

async function readPlan(source: V1Source, actorID: string): Promise<ReadPlan> {
  const data = readV1ScreensSource(source);

  const widgets = await readOpenedWidgets(data, source.openSealed);

  const plan = collectScreensPlan({
    source: data,
    widgets,
    endedAtMs: source.head.recordedAtMs,
    actorID,
  });

  return { data, plan };
}

async function runScreensImport(source: V1Source, target: StagedStore): Promise<ImportReport> {
  const read = await readPlan(source, target.actors.assistantID);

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
      'screens.layouts': plan.data.screens.reduce((sum, screen) => sum + screen.layouts.length, 0),
    },
    ...collectScreensAccounts(read.data.rowCounts, plan.imported),
    unseen: plan.leftOut,
  };
}

const SHORT_ID_PREFIXES = { screen: 'scn', layout: 'lay', file: 'fle' } as const;

// Fresh short IDs, as many as the drafted events ask for by kind.
async function readShortIDs(tx: ReadTransaction, log: EventLog, drafted: readonly ImportRecord[]) {
  const mint = (kind: keyof typeof SHORT_ID_PREFIXES) =>
    mintImportShortIDs(tx, log, {
      prefix: SHORT_ID_PREFIXES[kind],
      count: drafted.filter((record) => record.shortID === kind).length,
      ids: { bytes: (count) => crypto.getRandomValues(new Uint8Array(count)) },
    });

  return { screen: await mint('screen'), layout: await mint('layout'), file: await mint('file') };
}

// Publishes each widget that v1 had published, as the assistant did it there. The operation checks the
// page and what it reads, and the rules decide.
async function runPublishes(
  source: V1Source,
  session: ConversionSession,
): Promise<ConversionReport> {
  const read = await readPlan(source, '');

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
  const detail = pickPublishIssue(publish);

  const result: ConversionResult =
    detail === null
      ? await session.act('assistant', 'screens.publish-widget', {
          widgetID: publish.widgetID,
          revision: publish.revision,
        })
      : { kind: 'refused', detail };

  return pickPublishOutcome(publish, result);
}

function pickPublishIssue(publish: PlannedPublish): string | null {
  if (publish.isRetired) {
    return 'it is retired, so publish it once you bring it back';
  }

  return publish.revision === null ? "the revision that v1 published doesn't open" : null;
}

async function readMismatches(source: V1Source, target: StagedStore): Promise<readonly Mismatch[]> {
  const read = await readPlan(source, target.actors.assistantID);

  const plan = read.plan;

  const expected = buildScreensImport(plan.data, {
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

    const contents = new Map<string, Uint8Array>();

    for (const widget of plan.data.widgets) {
      for (const [fileID, content] of widget.contents) {
        contents.set(fileID, content);
      }
    }

    for (const file of expected.contents) {
      const fileID = file.fileID;

      const held = await readImportedFile(tx, log, fileID);

      if (!Bun.deepEquals(held?.bytes, contents.get(fileID))) {
        mismatches.push({
          what: `the widget file ${fileID}`,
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
