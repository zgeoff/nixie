import type { WriteTransaction } from '@heynixie/storage';
import { eraseEventRecord } from '../log/erase-event-record.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { findDraftIssue } from '../log/find-draft-issue.ts';
import { writeEventRecord } from '../log/write-event-record.ts';
import type { RecordWriter } from '../log/write-event-record.ts';
import { writeAbsentProjectionsStale } from '../projections/write-absent-projections-stale.ts';
import type { AppendDraft, JsonObject } from '../types.ts';

export interface HistoryRecord extends Omit<AppendDraft, 'payload' | 'attachments'> {
  readonly content:
    | { readonly kind: 'present'; readonly payload: JsonObject }
    | { readonly kind: 'erased'; readonly erasedAtMs: number | null };

  // Seeds an event as one that this install wrote. Without it the event reads as imported.
  readonly isNative?: true;
}

// Seed before opening the host so its normal replay builds the projections.
export async function seedHistory(
  tx: WriteTransaction,
  writer: RecordWriter,
  records: readonly HistoryRecord[],
): Promise<void> {
  const db = EVENTS_OWNER.toTables(tx);

  for (const record of records) {
    const { content, isNative, ...draft } = record;
    const payload = content.kind === 'present' ? content.payload : {};
    const issue = findDraftIssue({ ...draft, payload });

    if (issue !== undefined) {
      throw new Error(`invalid history event ${draft.eventID}: ${issue}`);
    }

    if (
      content.kind === 'erased' &&
      content.erasedAtMs !== null &&
      !Number.isSafeInteger(content.erasedAtMs)
    ) {
      throw new Error(
        `invalid history event ${draft.eventID}: set erasedAtMs to whole milliseconds or null`,
      );
    }

    await writeEventRecord(tx, writer, {
      ...draft,
      payload,
      shortID: draft.shortID ?? null,
      references: draft.references ?? [],
      clear: draft.clear ?? {},
      attachments: [],
    });

    if (content.kind === 'erased') {
      await eraseEventRecord(tx, draft.eventID, {
        atMs: content.erasedAtMs ?? draft.atMs,
        why: 'forget',
      });
    }

    await db
      .updateTable('events_log')
      .set({
        origin: isNative ? 'native' : 'imported',
        erased_why: null,
        erased_at_ms: content.kind === 'erased' ? content.erasedAtMs : null,
      })
      .where('event_id', '=', draft.eventID)
      .execute();
  }

  await writeAbsentProjectionsStale(
    tx,
    [],
    records.map((record) => record.kind),
  );
}
