import type { Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import { z } from 'zod';
import type { ReviewReason } from '../gate/gate-context';
import type { QuoteEvidenceResult } from './read-quote-evidence';
import { readSourceEvidence } from './read-source-evidence';
import { requireUnforgottenQuote } from './require-unforgotten-quote';
import type { SourceMessage } from './source-message';

export interface EventSearch {
  readonly quote: string;

  readonly eventID: number;
}

// The event is read from any thread, as log.read opens it. The event ID is the record's sequence, so
// the forget is read from it before the record is read: a forget that began leaves the record's key
// behind for a moment, then removes it.
export async function readEventEvidence(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  search: EventSearch,
): Promise<QuoteEvidenceResult> {
  await requireUnforgottenQuote(log.writer.db, search.eventID);

  const source = await readEventMessage(log, search);

  return typeof source === 'string'
    ? { status: 'review', reason: source }
    : readSourceEvidence(log, source, search.quote);
}

const messageSpan = z.object({ start: z.int(), end: z.int(), source: z.string() });
const messageFields = z.object({ text: z.string(), spans: z.array(messageSpan).optional() });

async function readEventMessage(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  search: EventSearch,
): Promise<SourceMessage | ReviewReason> {
  const [entry] = await readRecords(log, {
    afterSequence: search.eventID - 1,
    beforeSequence: search.eventID + 1,
    limit: 1,
  });

  if (entry === undefined) {
    return 'no_quote';
  }

  if (entry.record.kind !== 'owner_message') {
    return 'quote_not_typed';
  }

  if (entry.record.erasable.status !== 'readable') {
    return 'forgotten_evidence';
  }

  const fields = messageFields.safeParse(entry.record.erasable.fields);

  return fields.success
    ? {
        sequence: entry.record.sequence,
        text: fields.data.text,
        spans: fields.data.spans ?? [],
        sentAt: entry.record.recordedAt.getTime(),
        timeZone: ownerMessageCodec.tryDecodePartial(entry.record.payload)?.timeZone ?? null,
      }
    : 'no_quote';
}
