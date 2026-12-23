import type { MemoryProjection } from '@heynixie/events';
import { toErrorFields } from '@heynixie/logger';
import {
  ENCODE_BATCH_SUBJECTS,
  ENCODE_EVERY_MS,
  LOAD_BATCH_SUBJECTS,
  VECTORS_NAME,
  VECTOR_FORMAT,
} from './constants.ts';
import { createEncoderHandle } from './encoder/create-encoder-handle.ts';
import type { EncoderHandle } from './encoder/create-encoder-handle.ts';
import { createOwnerIndex } from './owners/create-owner-index.ts';
import type { OwnerIndex } from './owners/create-owner-index.ts';
import { findDeclarationIssue } from './owners/find-declaration-issue.ts';
import { toIndexName } from './owners/to-index-name.ts';
import { buildVectorQuery } from './ranking/build-vector-query.ts';
import { toStoredVector } from './ranking/create-vector-index.ts';
import type {
  EncoderSession,
  KeywordIndex,
  OwnerSearch,
  QueryVector,
  SearchDeclaration,
  SearchOptions,
  WorkContext,
} from './types.ts';
import { packStoredVectors } from './vectors/pack-stored-vectors.ts';
import { parseStoredVectors } from './vectors/parse-stored-vectors.ts';

// One per distribution, shared by every owner. Each owner feeds its own index from its own events
// and runs its own encode worker; the encoder is opened once for all of them.
export interface Search {
  readonly for: (owner: string, name?: string) => OwnerSearch;

  // Run it after the host stops, or after it fails to start. It resolves once the encoder has
  // released its model, which waits for an encode in flight.
  readonly close: () => Promise<void>;
}

export function createSearch(options: SearchOptions): Search {
  const issue = findDeclarationIssue(options.owners);

  if (issue !== undefined) {
    throw new Error(`cannot start search: ${issue}`);
  }

  const excludedWords = options.excludedWords ?? [];
  const encoder = options.encoder;
  const handle = encoder === null ? null : createEncoderHandle(encoder, options.report);
  const producer = encoder === null ? '' : `${encoder.id}#${VECTOR_FORMAT}`;

  // Close aborts each round in flight and waits for it. An aborted round stops waiting on the
  // encoder and writes nothing, so close never waits on a stalled encode, and a late answer reaches
  // no store.
  const rounds = new Set<Promise<void>>();
  const closing = new AbortController();

  const opened: KeywordIndex[] = [];

  // A failed open closes the indexes opened before it, so a refused start leaves none open.
  const openKeywords = (): KeywordIndex => {
    try {
      const keywords = options.openKeywordIndex();

      opened.push(keywords);

      return keywords;
    } catch (error) {
      const closeErrors = closeKeywordIndexes(opened);

      if (closeErrors.length === 0) {
        throw error;
      }

      throw new AggregateError(
        closeErrors,
        `a keyword index failed to open (${toErrorMessage(error)}), and ${String(closeErrors.length)} of the ${String(opened.length)} opened before it failed to close`,
        { cause: error },
      );
    }
  };

  const owners = new Map(
    options.owners.map((owner) => {
      const keywords = openKeywords();

      const index = createOwnerIndex({
        declarations: owner.declarations,
        keywords,
        hasEncoder: encoder !== null,
        excludedWords,
        keepsFunctionWords: owner.keepsFunctionWords === true,
      });

      const scope = buildOwnerSearch({
        owner: owner.owner,
        vectorsName: owner.name === undefined ? VECTORS_NAME : `${VECTORS_NAME}.${owner.name}`,
        suffix: owner.name === undefined ? '' : `-${owner.name}`,
        declarations: owner.declarations,
        index,
        handle,
        producer,
        excludedWords,
        rounds,
        closing: closing.signal,
        report: options.report,
      });

      return [toIndexName(owner.owner, owner.name), { keywords, scope }];
    }),
  );

  return {
    for: (owner, name) => {
      const index = toIndexName(owner, name);
      const found = owners.get(index);

      if (found === undefined) {
        throw new Error(`${index} declares no search; add its declarations to the search options`);
      }

      return found.scope;
    },

    close: async () => {
      closing.abort();

      await Promise.allSettled(rounds);

      const closeErrors = closeKeywordIndexes([...owners.values()].map((owner) => owner.keywords));

      // The encoder releases its model only after a run in flight ends, so this waits for it.
      await handle?.close();

      if (closeErrors.length === 1) {
        throw closeErrors[0];
      }

      if (closeErrors.length > 1) {
        throw new AggregateError(
          closeErrors,
          `${String(closeErrors.length)} keyword indexes failed to close`,
        );
      }
    },
  };
}

// Closes each index, every one even when an earlier close throws, and returns the errors thrown.
function closeKeywordIndexes(indexes: readonly KeywordIndex[]): unknown[] {
  const errors: unknown[] = [];

  for (const keywords of indexes) {
    try {
      keywords.close();
    } catch (error) {
      errors.push(error);
    }
  }

  return errors;
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface OwnerParts {
  readonly owner: string;

  // What its vectors are stored under, beside each event.
  readonly vectorsName: string;

  // Ends the name of its feed and its encode worker, so two indexes of one owner never share one.
  readonly suffix: string;
  readonly declarations: readonly SearchDeclaration[];
  readonly index: OwnerIndex;
  readonly handle: EncoderHandle | null;
  readonly producer: string;
  readonly excludedWords: readonly string[];
  readonly rounds: Set<Promise<void>>;
  readonly closing: AbortSignal;
  readonly report: SearchOptions['report'];
}

function buildOwnerSearch(parts: OwnerParts): OwnerSearch {
  const feed: MemoryProjection = {
    name: `search${parts.suffix}`,
    kinds: parts.declarations.map((declaration) => declaration.kind),

    // A text function that throws on a payload leaves that event out, because the log runs this
    // after commit and in replay, where a throw would fail the write or the start.
    apply: (event) => {
      try {
        parts.index.apply(event);
      } catch (error) {
        parts.report({
          kind: 'declaration-text',
          eventID: event.eventID,
          detail: toErrorName(error),
        });
      }
    },
    forget: (envelope) => {
      parts.index.forget(envelope);
    },
    clear: () => {
      parts.index.clear();
    },
  };

  // Set only once the stored vectors load, so a failed read loads them again on the next round.
  const loaded = { done: false };

  const runWork = async (context: WorkContext) => {
    if (parts.handle === null) {
      return;
    }

    if (!loaded.done) {
      loaded.done = await runStoredVectorsLoad(parts, context);
    }

    if (context.closing.aborted) {
      return;
    }

    parts.handle.startOpenIfDue(context.atMs);

    const session = parts.handle.toSession();

    if (session === null) {
      return;
    }

    const encoded = await runEncodeBatch(
      session,
      parts.index.collectWaiting(ENCODE_BATCH_SUBJECTS),
      {
        index: parts.index,
        closing: context.closing,
        signal: context.signal,
        report: parts.report,
      },
    );

    if (encoded.length === 0) {
      return;
    }

    await context.write(async (tx) => {
      for (const text of encoded) {
        if (!parts.index.isCurrent(text.key, text.eventID)) {
          continue;
        }

        const stored = await tx.derived.put({
          eventID: text.eventID,
          name: parts.vectorsName,
          producer: parts.producer,
          bytes: packStoredVectors(text.vectors),
        });

        if (stored === 'stored') {
          tx.afterCommit(() => {
            parts.index.setVectors(text.key, text.eventID, text.vectors);
          });
        }
      }
    });
  };

  // An owner that declares only keywords never needs a query vector.
  const queryHandle = parts.index.isVectoring ? parts.handle : null;

  return {
    feed,
    encodeWorker: {
      name: `encode-search${parts.suffix}`,
      everyMs: ENCODE_EVERY_MS,
      runsWhileHeld: true,
      work: async (context) => {
        const running = runWork({
          ...context,
          closing: AbortSignal.any([context.closing, parts.closing]),
          signal: AbortSignal.any([context.signal, parts.closing]),
        });

        parts.rounds.add(running);

        try {
          await running;
        } finally {
          parts.rounds.delete(running);
        }
      },
    },
    encodeQuery: (text) =>
      runQueryEncode(queryHandle, buildVectorQuery(text, parts.excludedWords), {
        owner: parts.owner,
        report: parts.report,
      }),
    readHits: parts.index.readHits,
  };
}

function toErrorName(error: unknown): string {
  return toErrorFields(error).error;
}

// Loads the vectors stored for each current source whose encoder matches, without opening the
// encoder, a few subjects to each read transaction. Returns false when the round was aborted first.
async function runStoredVectorsLoad(parts: OwnerParts, context: WorkContext): Promise<boolean> {
  const waiting = parts.index.collectWaiting(Number.POSITIVE_INFINITY);

  for (let start = 0; start < waiting.length; start += LOAD_BATCH_SUBJECTS) {
    if (context.closing.aborted) {
      return false;
    }

    const batch = waiting.slice(start, start + LOAD_BATCH_SUBJECTS);

    await context.read(async (tx) => {
      for (const text of batch) {
        const stored = await tx.derived.read(text.eventID, parts.vectorsName);

        const vectors =
          stored.kind === 'present' && stored.producer === parts.producer
            ? parseStoredVectors(stored.bytes)
            : null;

        if (vectors !== null) {
          parts.index.setVectors(text.key, text.eventID, vectors);
        }
      }
    });
  }

  return true;
}

interface EncodedText {
  readonly key: string;
  readonly eventID: string;
  readonly vectors: readonly Int8Array[];
}

interface EncodeBatchContext {
  readonly index: OwnerIndex;

  // Aborts when nixie begins to stop. The encode under way goes on, and no other text starts.
  readonly closing: AbortSignal;
  readonly signal: AbortSignal;
  readonly report: SearchOptions['report'];
}

// A text that fails to encode is reported and left out until its subject's next event, so one bad
// text never keeps the rest waiting.
async function runEncodeBatch(
  session: EncoderSession,
  waiting: readonly (Omit<EncodedText, 'vectors'> & { readonly texts: readonly string[] })[],
  context: EncodeBatchContext,
): Promise<readonly EncodedText[]> {
  const encoded: EncodedText[] = [];

  for (const text of waiting) {
    if (context.closing.aborted) {
      break;
    }

    // The vector index scores a subject by its best vector, so each text's chunks stand alone.
    const chunks = text.texts
      .filter((one) => one.trim() !== '')
      .flatMap((one) => session.splitText?.(one) ?? [one]);

    try {
      const vectors =
        chunks.length === 0
          ? []
          : await runUntilAborted(session.encode(chunks, 'document'), context.signal);

      if (vectors === null) {
        break;
      }

      encoded.push({
        key: text.key,
        eventID: text.eventID,
        vectors: vectors.map((vector) => toStoredVector(vector)),
      });
    } catch (error) {
      context.index.setFailed(text.key, text.eventID);

      context.report({
        kind: 'document-encode',
        eventID: text.eventID,
        detail: toErrorName(error),
      });
    }
  }

  return encoded;
}

// Resolves null once signal aborts, so a round never waits on a stalled encode; its late answer is
// dropped.
async function runUntilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T | null> {
  if (signal.aborted) {
    return null;
  }

  const aborted = Promise.withResolvers<null>();

  const onAbort = () => {
    aborted.resolve(null);
  };

  signal.addEventListener('abort', onAbort, { once: true });

  try {
    return await Promise.race([work, aborted.promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

interface QueryEncodeContext {
  readonly owner: string;
  readonly report: SearchOptions['report'];
}

async function runQueryEncode(
  handle: EncoderHandle | null,
  query: string,
  context: QueryEncodeContext,
): Promise<QueryVector> {
  if (handle === null) {
    return { kind: 'none', reason: 'no-encoder' };
  }

  if (query.trim() === '') {
    return { kind: 'none', reason: 'no-text' };
  }

  const session = handle.toSession();

  if (session === null) {
    return { kind: 'none', reason: handle.toReadiness() === 'failed' ? 'failed' : 'not-ready' };
  }

  try {
    const [vector] = await session.encode([query], 'query');

    return vector === undefined
      ? { kind: 'none', reason: 'failed' }
      : { kind: 'vector', vector: [...toStoredVector(vector)] };
  } catch (error) {
    context.report({ kind: 'query-encode', owner: context.owner, detail: toErrorName(error) });

    return { kind: 'none', reason: 'failed' };
  }
}
