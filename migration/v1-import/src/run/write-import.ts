import type { EventLog, JsonObject, Reference } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ImportRecord } from '@heynixie/events/import';
import type { ReadTransaction } from '@heynixie/storage';
import type { FeatureImporter, ImportReport, Mismatch, StagedStore } from '../extension/types.ts';
import {
  buildHistoryImports,
  historySystemActorID,
  pickEventIDs,
} from '../history/build-history-imports.ts';
import { collectHistoryGaps } from '../history/collect-history-gaps.ts';
import { collectHistoryMismatches } from '../history/collect-history-mismatches.ts';
import type { ReadBack } from '../history/collect-history-mismatches.ts';
import { collectFollowUps } from './collect-follow-ups.ts';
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
  StagedTarget,
} from './types.ts';

const batchSize = 500;

export interface Written {
  readonly kind: 'written';
  readonly manifest: Omit<ImportManifest, 'sourceFingerprint'>;
}

interface StagedParts {
  readonly actors: readonly ImportedActor[];
  readonly fingerprint: StagedStore['fingerprint'];
}

// Writes v1 history, then each feature importer's state, into the staged store, converts v1
// definitions in the conversion window, and verifies all of it before anything is activated. The
// actors are already staged.
export async function writeImport(
  staged: StagedTarget,
  importers: readonly FeatureImporter[],
  checked: CheckedSource,
  parts: StagedParts,
): Promise<Written | Refused> {
  const actors = parts.actors;

  const roles = {
    ownerID: readActorID(actors, 'owner'),
    assistantID: readActorID(actors, 'assistant'),
  };

  const eventIDs = pickEventIDs(checked.snapshot.records, () => crypto.randomUUID());

  const extraReferences = new Map<number, Reference[]>();
  const payloads = new Map<number, JsonObject>();

  for (const importer of importers) {
    const asked = importer.historyReferences?.(checked.source);
    const found = asked === undefined ? new Map<number, readonly Reference[]>() : await asked;

    for (const [sequence, references] of found) {
      if (!eventIDs.has(sequence)) {
        return refuse([
          {
            code: 'staging-failed',
            detail: `${importer.name}: no v1 record has sequence ${String(sequence)}, so no history event can carry its reference`,
          },
        ]);
      }

      extraReferences.set(sequence, [...(extraReferences.get(sequence) ?? []), ...references]);
    }

    const askedPayloads = importer.historyPayloads?.(checked.source);
    const kept = askedPayloads === undefined ? new Map<number, JsonObject>() : await askedPayloads;

    for (const [sequence, payload] of kept) {
      if (!eventIDs.has(sequence) || payloads.has(sequence)) {
        return refuse([
          {
            code: 'staging-failed',
            detail: `${importer.name}: v1 sequence ${String(sequence)} has no record, or another importer already replaces its payload`,
          },
        ]);
      }

      payloads.set(sequence, payload);
    }
  }

  const records = buildHistoryImports({
    records: checked.snapshot.records,
    eventIDs,
    extraReferences,
    payloads,
    keyStates: checked.keyStates,
    opened: checked.opened,
    actors: roles,
  });

  for (let start = 0; start < records.length; start += batchSize) {
    const batch = records.slice(start, start + batchSize);

    const result = await staged.write((tx, log) => importEvents(tx, log, batch));

    if (result.kind === 'refused') {
      return refuse([
        { code: 'staging-failed', detail: `history: ${result.reason}: ${result.detail}` },
      ]);
    }
  }

  const target: StagedStore = {
    write: (work) => staged.write(work),
    read: (work) => staged.read(work),
    eventIDOf: (sequence) => {
      const eventID = eventIDs.get(sequence);

      if (eventID === undefined) {
        throw new Error(`no v1 record has sequence ${String(sequence)}`);
      }

      return eventID;
    },
    actors: { ...roles, systemID: historySystemActorID },
    fingerprint: parts.fingerprint,
  };

  const reports: ImportReport[] = [];

  for (const importer of importers) {
    const report = await importer.run(checked.source, target);

    reports.push(report);
  }

  const runRefusals = reports.flatMap((report) => report.refusals ?? []);

  if (runRefusals.length > 0) {
    return refuse(runRefusals);
  }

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

  const erasedByImporters = new Set(reports.flatMap((report) => report.erasedHistory ?? []));

  const mismatches: Mismatch[] = collectHistoryMismatches(checks, erasedByImporters);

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
      records,
      reports,
      actors,
      generatedActors: staged.generatedActors,
      conversions: converted.reports,
      accounts,
      unseen,
      byHand,
    }),
  };
}

function readActorID(actors: readonly ImportedActor[], role: ImportedActor['role']): string {
  const actor = actors.find((candidate) => candidate.role === role);

  if (actor === undefined) {
    throw new Error(`the import stages no ${role} actor`);
  }

  return actor.id;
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
  readonly records: readonly ImportRecord[];
  readonly reports: readonly ImportReport[];
  readonly actors: readonly ImportedActor[];
  readonly generatedActors: readonly GeneratedActor[];
  readonly conversions: ImportManifest['conversions'];
  readonly accounts: ImportManifest['accounts'];
  readonly unseen: ImportManifest['unseen'];
  readonly byHand: ImportManifest['followUps'];
}

function buildManifest(
  checked: CheckedSource,
  parts: ManifestParts,
): Omit<ImportManifest, 'sourceFingerprint'> {
  const history = collectHistoryGaps(checked.snapshot.records, checked.keyStates);

  const counts: Record<string, number> = {
    'history.events': parts.records.length,
    'history.erased':
      parts.records.filter((record) => record.content.kind === 'erased').length -
      history.missingKeys.length,
    'history.key-missing': history.missingKeys.length,
    'history.unrecognised': history.unrecognisedKinds.length,
  };

  for (const report of parts.reports) {
    Object.assign(counts, report.counts);
  }

  return {
    head: checked.snapshot.records.at(-1)?.sequence ?? null,
    actors: parts.actors,
    generatedActors: parts.generatedActors,
    counts,
    tables: checked.tables,
    excluded: parts.reports.flatMap((report) => report.excluded).filter((entry) => entry.rows > 0),
    history,
    conversions: parts.conversions,
    accounts: parts.accounts,
    unseen: parts.unseen,
    followUps: [...collectFollowUps(checked.tables), ...parts.byHand],
  };
}
