import type { EventLog, Reference } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ReadTransaction } from '@heynixie/storage';
import { TEXT_SUBJECT_TYPE } from '@heynixie/texts';
import type {
  FeatureImporter,
  ImportReport,
  Mismatch,
  Refusal,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import { z } from 'zod';
import { buildTextRecord } from './build-text-record.ts';
import { collectTextMismatches } from './collect-text-mismatches.ts';
import type { StagedText } from './collect-text-mismatches.ts';
import { readV1TextSource } from './read-v1-text-source.ts';
import type { V1TextSource } from './types.ts';

// Imports the texts that v1's phone number received into the texts feature. The number and its key stay
// behind, because v1 read them from the deployment's files.
export function v1Texts(): FeatureImporter {
  return {
    name: 'texts',
    tables: ['phone_texts', 'phone_send_claims'],
    check: readRefusals,
    historyReferences: readHistoryCopies,
    run: runTextsImport,
    verify: readMismatches,
  };
}

// A source that lacks a table or a column, or holds a value v1 never wrote, is damaged. The detail
// names the column at most, because a value could be somebody's words.
async function readRefusals(source: V1Source): Promise<readonly Refusal[]> {
  try {
    await readV1TextSource(source);

    return [];
  } catch (error) {
    const found = pickDamage(error);

    if (found === null) {
      throw error;
    }

    return [
      {
        code: 'source-damaged',
        detail: `v1's texts can't be read: ${found}. Restore the v1 data from a backup taken by v1, and import again.`,
      },
    ];
  }
}

function pickDamage(error: unknown): string | null {
  if (error instanceof z.ZodError) {
    const columns = error.issues.map((issue) => issue.path.join('.'));

    return `a value that v1 never wrote is in ${columns.join(', ')}`;
  }

  if (error instanceof SyntaxError) {
    return "a text's words are no JSON";
  }

  return error instanceof Error && error.name === 'SQLiteError' ? error.message : null;
}

// Each v1 record about a text holds a copy of its words, so a forget of the text erases it too. A wake
// can hold several texts.
async function readHistoryCopies(
  source: V1Source,
): Promise<ReadonlyMap<number, readonly Reference[]>> {
  const read = await readV1TextSource(source);

  const copies = read.texts.flatMap((text) =>
    text.sequences.map((sequence) => ({
      sequence,
      reference: {
        role: 'copies' as const,
        target: { type: TEXT_SUBJECT_TYPE, id: text.textID },
      },
    })),
  );

  const bySequence = Map.groupBy(copies, (copy) => copy.sequence);

  return new Map(
    [...bySequence].map(([sequence, held]) => [sequence, held.map((copy) => copy.reference)]),
  );
}

async function runTextsImport(source: V1Source, target: StagedStore): Promise<ImportReport> {
  const read = await readV1TextSource(source);

  const records = read.texts.map((text) =>
    buildTextRecord(text, crypto.randomUUID(), target.actors),
  );

  const result = await target.write((tx, log) => importEvents(tx, log, records));

  if (result.kind === 'refused') {
    throw new Error(`the event log refused an imported text (${result.reason}): ${result.detail}`);
  }

  return {
    counts: { 'texts.arrived': read.texts.length },
    accounted: {
      phone_texts: {
        kind: 'rows',
        imported: read.texts.length,
        skipped: read.forgottenCount + read.lostCount,
        pending: 0,
        unrepresentable: 0,
      },
      phone_send_claims: {
        kind: 'rows',
        imported: 0,
        skipped: read.claimCount,
        pending: 0,
        unrepresentable: 0,
      },
    },
    excluded: collectExcluded(read),
    byHand:
      read.texts.length + read.forgottenCount + read.lostCount + read.claimCount > 0
        ? [
            "Connect your number on nixie's Texts page soon after the move. A text that comes before then never reaches nixie.",
          ]
        : [],
  };
}

function collectExcluded(read: V1TextSource): ImportReport['excluded'] {
  return [
    { table: 'phone_texts', rows: read.forgottenCount, reason: 'a text you forgot' },
    {
      table: 'phone_texts',
      rows: read.lostCount,
      reason: 'a text whose words v1 no longer holds, because its key is gone',
    },
    {
      table: 'phone_send_claims',
      rows: read.claimCount,
      reason:
        "v1's match of a finished send to a text at the provider, which nixie needs only while a send is open",
    },
  ].filter((entry) => entry.rows > 0);
}

async function readMismatches(source: V1Source, target: StagedStore): Promise<readonly Mismatch[]> {
  const read = await readV1TextSource(source);
  const staged = await target.read((tx, log) => readStagedTexts(tx, log));

  const wanted = read.texts.map((text) => buildTextRecord(text, '', target.actors));

  return collectTextMismatches(wanted, staged);
}

const PAGE_SIZE = 1000;

async function readStagedTexts(tx: ReadTransaction, log: EventLog): Promise<readonly StagedText[]> {
  const found: StagedText[] = [];
  let afterSeq = 0;

  for (;;) {
    const page = await log.read(tx, { afterSeq, limit: PAGE_SIZE });

    for (const event of page.filter((one) => one.subject.type === TEXT_SUBJECT_TYPE)) {
      const payload = await log.readPayload(tx, event.eventID);

      found.push({
        textID: event.subject.id,
        shortID: event.shortID,
        atMs: event.atMs,
        clear: event.clear,
        payload: payload.kind === 'present' ? payload.payload : null,
      });
    }

    const last = page.at(-1);

    if (last === undefined) {
      return found;
    }

    afterSeq = last.seq;
  }
}
