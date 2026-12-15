import type { LogRecord as ContractRecord, LiveTopic } from '@heynixie/contract';
import {
  readRecords,
  startRecordWake,
  subscribeToChanged,
  subscribeToCommits,
} from '@heynixie/log/records';
import type { LogRecord } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import { readProposalsBySequence } from '@heynixie/proposals';
import { withEventMeta } from '@orpc/server';
import type { APIContext, Identity } from '../types';
import { sessionRevokedCodec } from '../utils/session-revoked-codec';
import { pickLiveStart } from './pick-live-start';
import { readExpiryNotice } from './read-expiry-notice';
import type { RemovedSequences, VisibleOptions } from './read-visible-record';
import { readVisibleRecord } from './read-visible-record';

export interface PageStream {
  readonly head: number;
  readonly afterSequence: number | undefined;
  readonly lastEventID: string | undefined;
  readonly thread: string | undefined;
  readonly clipPayloads: boolean | undefined;
  readonly activity?: boolean | undefined;
  readonly signal: AbortSignal | undefined;

  readonly buildUnauthorized: () => Error;
}

type PageEvent =
  | { readonly kind: 'opened' }
  | { readonly kind: 'record'; readonly record: ContractRecord }
  | { readonly kind: 'activity'; readonly thread: string; readonly text: string | null }
  | { readonly kind: 'changed'; readonly topics: LiveTopic[] };

const batchSize = 100;

// The events of a page's stream: opened once it listens on the writer's commits, then the records
// of the thread on screen in sequence order, and a changed event for each run of topics. A record
// that revokes the caller ends the stream, whether or not the page asked for a thread.
export async function* streamLivePage(
  context: APIContext,
  caller: Identity,
  stream: PageStream,
): AsyncGenerator<PageEvent, void, undefined> {
  const cursor = { after: pickLiveStart(stream) };

  const topics = new Set<LiveTopic>();

  const removed: RemovedSequences = { held: null };
  const activity = stream.activity === true ? context.activity : undefined;
  let onActivity: (() => void) | undefined;
  let stopActivity: (() => void) | undefined;
  let previous: string | null = null;
  let pendingWrites = false;

  const wake = startRecordWake({
    subscribeToChanges: (onChange) => {
      const stopWrites = subscribeToLiveWrites(context.log.writer, topics, () => {
        pendingWrites = true;

        onChange();
      });

      onActivity = onChange;

      return () => {
        onActivity = undefined;

        stopWrites();
        stopActivity?.();
      };
    },
    ...(stream.signal === undefined ? {} : { signal: stream.signal }),
  });

  try {
    yield { kind: 'opened' };

    while (stream.signal?.aborted !== true) {
      wake.reset();

      pendingWrites = false;

      const batch = await readBatch(context, stream.thread, cursor.after);

      // Only the proposal IDs are fixed at creation. Read mutable fields as each record goes out.
      const proposals = await readProposalsBySequence(
        context.log.writer.db,
        batch.flatMap((entry) =>
          entry.record.thread === stream.thread ? [entry.record.sequence] : [],
        ),
      );

      const page = { ...stream, removed, proposals };

      for (const entry of batch) {
        const record = entry.record;

        // A replay or a run of writes can fill every batch, so the topics that wait go out between
        // records, and a pause never waits for the replay to reach the head.
        yield* takeChanged(topics);
        cursor.after = record.sequence;

        if (isRevokeOfCaller(record, caller)) {
          throw stream.buildUnauthorized();
        }

        const visible = await readThreadRecord(context, record, page);

        if (visible !== null) {
          yield withEventMeta(
            { kind: 'record' as const, record: visible },
            { id: String(record.sequence) },
          );
        }
      }

      yield* takeChanged(topics);

      // A revoke may have committed while the client was consuming this batch. Drain the log
      // before reading the current line, which has no replay cursor of its own.
      if (batch.length === batchSize || pendingWrites) {
        continue;
      }

      if (activity !== undefined && stream.thread !== undefined && onActivity !== undefined) {
        stopActivity ??= activity.subscribe(stream.thread, onActivity);

        const text = activity.read(stream.thread);

        if (text !== undefined && text !== previous) {
          previous = text;
          yield { kind: 'activity', thread: stream.thread, text };
        }
      }

      await wake.wait();
    }
  } finally {
    wake.stop();
  }
}

function subscribeToLiveWrites(
  writer: Pick<Writer, 'commits'>,
  topics: Set<LiveTopic>,
  onChange: () => void,
): () => void {
  const stopCommits = subscribeToCommits(writer, onChange);

  const stopChanged = subscribeToChanged(writer, (changed) => {
    for (const topic of changed) {
      topics.add(topic);
    }

    onChange();
  });

  return () => {
    stopCommits();
    stopChanged();
  };
}

// A page with no thread reads only the records that could revoke it.
function readBatch(context: APIContext, thread: string | undefined, afterSequence: number) {
  return readRecords(context.log, {
    afterSequence,
    limit: batchSize,
    ...(thread === undefined ? { kinds: [sessionRevokedCodec.kind] } : {}),
  });
}

function* takeChanged(topics: Set<LiveTopic>): Generator<PageEvent, void, undefined> {
  if (topics.size === 0) {
    return;
  }

  const changed = [...topics];

  topics.clear();
  yield { kind: 'changed', topics: changed };
}

function isRevokeOfCaller(record: LogRecord, caller: Identity): boolean {
  return (
    record.kind === sessionRevokedCodec.kind &&
    sessionRevokedCodec.decode(record.payload).identityID === caller.identityID
  );
}

// The record as the page shows it, or the notice that an expiry gives the thread on screen.
function readThreadRecord(
  context: APIContext,
  record: LogRecord,
  stream: PageStream & VisibleOptions,
): Promise<ContractRecord | null> {
  if (record.thread !== null && record.thread === stream.thread) {
    return readVisibleRecord(context, record, stream);
  }

  return stream.thread === undefined
    ? Promise.resolve(null)
    : readExpiryNotice(context, record, stream.thread);
}
