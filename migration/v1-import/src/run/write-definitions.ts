import type { EventLog } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import type { ReadTransaction } from '@heynixie/storage';
import { z } from 'zod';
import type { FeatureImporter, Mismatch } from '../extension/types.ts';
import { collectHistoryGaps } from '../history/collect-history-gaps.ts';
import { collectHistoryMismatches } from '../history/collect-history-mismatches.ts';
import type { ReadBack } from '../history/collect-history-mismatches.ts';
import { buildStagedStore } from './build-staged-store.ts';
import { collectFollowUps } from './collect-follow-ups.ts';
import { collectGeneralSteps } from './collect-general-steps.ts';
import { collectUnaccountedRows } from './collect-unaccounted-rows.ts';
import type { GivenAccount } from './collect-unaccounted-rows.ts';
import { convertDefinitions } from './convert-definitions.ts';
import { refuse } from './refuse.ts';
import type {
  CheckedSource,
  GeneratedActor,
  ImportManifest,
  ImportedActor,
  Refused,
  StagedParts,
  StagedTarget,
  V1Sandbox,
  WrittenHistory,
} from './types.ts';

export interface WrittenImport {
  readonly kind: 'written';
  readonly manifest: Omit<ImportManifest, 'sourceFingerprint'>;
}

export interface HistoryParts extends StagedParts {
  // what the step before the starter rules wrote
  readonly history: WrittenHistory;
}

// Converts v1's definitions through v2's operations, under the rules that the distribution wrote,
// and then checks the whole import against v1 before anything is activated.
export async function writeDefinitions(
  staged: StagedTarget,
  importers: readonly FeatureImporter[],
  checked: CheckedSource,
  parts: HistoryParts,
): Promise<WrittenImport | Refused> {
  const records = parts.history.records;
  const reports = parts.history.reports;

  const converted = await convertDefinitions(staged, importers, checked.source);

  if (converted.kind === 'refused') {
    return converted;
  }

  const accounts: GivenAccount[] = [
    ...importers.flatMap((importer, index) =>
      Object.entries(reports[index]?.accounted ?? {}).map(([table, account]) => ({
        importer: importer.name,
        table,
        account,
      })),
    ),
    ...converted.accounts,
  ];

  const unseen = importers.flatMap((importer, index) =>
    (reports[index]?.unseen ?? []).map((item) => ({
      importer: importer.name,
      what: item.what,
      detail: item.detail,
    })),
  );

  const byHand = importers.flatMap((importer, index) =>
    (reports[index]?.byHand ?? []).map((detail) => ({
      kind: 'by-hand' as const,
      importer: importer.name,
      detail,
    })),
  );

  const checks = await staged.read(async (tx, log) => {
    const read = [];

    for (const record of records) {
      const back = await readBack(tx, log, record);

      read.push({ record, read: back });
    }

    return read;
  });

  const mismatches: Mismatch[] = collectHistoryMismatches(checks);
  const target = buildStagedStore(staged, parts.history.eventIDs, parts);

  for (const importer of importers) {
    const found = await importer.verify(checked.source, target);

    mismatches.push(...found);
  }

  if (mismatches.length > 0) {
    return refuse(
      mismatches.map((mismatch) => ({
        code: 'verify-failed',
        detail: `${mismatch.what}: ${mismatch.detail}`,
      })),
    );
  }

  // After verify, so an importer's own refusal, which names what to fix, is what the owner sees.
  const unaccounted = collectUnaccountedRows(
    checked.tables,
    importers.map((importer) => importer.name),
    accounts,
  );

  if (unaccounted.length > 0) {
    return refuse(unaccounted);
  }

  return {
    kind: 'written',
    manifest: buildManifest(checked, {
      history: parts.history,
      actors: parts.actors,
      generatedActors: staged.generatedActors,
      conversions: converted.reports,
      accounts,
      unseen,
      byHand,
      sandboxes: readV1Sandboxes(checked),
    }),
  };
}

async function readBack(
  tx: ReadTransaction,
  log: EventLog,
  record: ImportRecord,
): Promise<ReadBack> {
  const attachments = record.content.kind === 'present' ? (record.content.attachments ?? []) : [];
  const attachmentReads = [];

  for (const attachment of attachments) {
    const attachmentRead = await log.readAttachment(tx, attachment.attachmentID);

    attachmentReads.push(attachmentRead);
  }

  return {
    envelope: await log.readEnvelope(tx, record.eventID),
    payload: await log.readPayload(tx, record.eventID),
    attachments: attachmentReads,
  };
}

interface ManifestParts {
  readonly history: WrittenHistory;
  readonly actors: readonly ImportedActor[];
  readonly generatedActors: readonly GeneratedActor[];
  readonly conversions: ImportManifest['conversions'];
  readonly accounts: ImportManifest['accounts'];
  readonly unseen: ImportManifest['unseen'];
  readonly byHand: ImportManifest['followUps'];
  readonly sandboxes: readonly V1Sandbox[];
}

function buildManifest(checked: CheckedSource, parts: ManifestParts): WrittenImport['manifest'] {
  const history = collectHistoryGaps(checked.snapshot.records, checked.keyStates);
  const records = parts.history.records;
  const reports = parts.history.reports;

  const counts: Record<string, number> = {
    'history.events': records.length,
    'history.erased':
      records.filter((record) => record.content.kind === 'erased').length -
      history.missingKeys.length,
    'history.key-missing': history.missingKeys.length,
    'history.unrecognised': history.unrecognisedKinds.length,
  };

  for (const report of reports) {
    Object.assign(counts, report.counts);
  }

  return {
    head: checked.snapshot.records.at(-1)?.sequence ?? null,
    actors: parts.actors,
    generatedActors: parts.generatedActors,
    counts,
    tables: checked.tables,
    excluded: reports.flatMap((report) => report.excluded).filter((entry) => entry.rows > 0),
    history,
    conversions: parts.conversions,
    accounts: parts.accounts,
    unseen: parts.unseen,
    followUps: [
      ...collectFollowUps(checked.tables),
      ...parts.byHand,
      ...collectGeneralSteps(parts.sandboxes),
    ],
  };
}

const sandboxRow = z.object({ sandbox_id: z.string(), owner: z.string() });

// The sandboxes that v1 never destroyed, in the order it made them. v1 deletes the row of one that
// it destroyed.
function readV1Sandboxes(checked: CheckedSource): readonly V1Sandbox[] {
  if (!checked.tables.some((entry) => entry.table === 'sandboxes')) {
    return [];
  }

  return checked.source
    .all('SELECT sandbox_id, owner FROM sandboxes ORDER BY created_sequence, sandbox_id')
    .map((row) => sandboxRow.parse(row))
    .map((row) => ({ sandboxID: row.sandbox_id, owner: row.owner }));
}
