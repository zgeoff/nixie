import type { EventEnvelope, ProjectedEvent, SubjectRef } from '@heynixie/events';
import { match } from 'ts-pattern';
import { collectMergedRankings } from '../ranking/collect-merged-rankings.ts';
import type { RankedMatch } from '../ranking/collect-merged-rankings.ts';
import { createVectorIndex } from '../ranking/create-vector-index.ts';
import { splitContentWords } from '../ranking/split-content-words.ts';
import { pickSearchMode } from '../search-modes/pick-search-mode.ts';
import type {
  KeywordIndex,
  SearchDeclaration,
  SearchHit,
  SearchRequest,
  SearchResult,
} from '../types.ts';

// What the subject's current source gives the vector index.
type VectorState =
  | { readonly kind: 'none' }
  | { readonly kind: 'waiting'; readonly text: string }
  | { readonly kind: 'failed' }
  | { readonly kind: 'ready' };

interface SubjectEntry {
  readonly subject: SubjectRef;
  readonly seq: number;
  readonly eventID: string;
  readonly hasKeywords: boolean;
  readonly vectors: VectorState;
}

interface WaitingText {
  readonly key: string;
  readonly eventID: string;
  readonly text: string;
}

export interface OwnerIndexOptions {
  readonly declarations: readonly SearchDeclaration[];
  readonly keywords: KeywordIndex;

  // False with no encoder wired, so no text waits for vectors that never come.
  readonly hasEncoder: boolean;
  readonly excludedWords: readonly string[];
}

export interface OwnerIndex {
  readonly isVectoring: boolean;
  readonly apply: (event: ProjectedEvent) => void;
  readonly forget: (envelope: EventEnvelope) => void;
  readonly collectWaiting: (limit: number) => readonly WaitingText[];
  readonly isCurrent: (key: string, eventID: string) => boolean;
  readonly setVectors: (key: string, eventID: string, vectors: readonly Int8Array[]) => boolean;
  readonly setFailed: (key: string, eventID: string) => void;
  readonly readHits: (request: SearchRequest) => SearchResult;
}

// One owner's subjects, each indexed from its current source: the latest event of a declared kind
// that gives text. Lives in process memory only; the log replays it at start.
export function createOwnerIndex(options: OwnerIndexOptions): OwnerIndex {
  const declarations = new Map(
    options.declarations.map((declaration) => [declaration.kind, declaration]),
  );

  const entries = new Map<string, SubjectEntry>();

  const vectorIndex = createVectorIndex();

  const isVectoring =
    options.hasEncoder &&
    options.declarations.some((declaration) => declaration.vectors !== undefined);

  const remove = (key: string) => {
    options.keywords.remove(key);
    vectorIndex.remove(key);
    entries.delete(key);
  };

  return {
    isVectoring,
    apply: (event) => {
      const declaration = declarations.get(event.kind);
      const keywordText = declaration?.keywords?.(event.data) ?? null;
      const vectorText = isVectoring ? (declaration?.vectors?.(event.data) ?? null) : null;

      if (keywordText === null && vectorText === null) {
        return;
      }

      const key = toSubjectKey(event.subject);

      if (keywordText === null) {
        options.keywords.remove(key);
      } else {
        options.keywords.set(key, splitContentWords(keywordText));
      }

      vectorIndex.remove(key);

      entries.set(key, {
        subject: event.subject,
        seq: event.seq,
        eventID: event.eventID,
        hasKeywords: keywordText !== null,
        vectors: vectorText === null ? { kind: 'none' } : { kind: 'waiting', text: vectorText },
      });
    },

    // An erased event at or after the current source drops the subject, in replay as live, until
    // its next event.
    forget: (envelope) => {
      const key = toSubjectKey(envelope.subject);
      const entry = entries.get(key);

      if (entry !== undefined && envelope.seq >= entry.seq) {
        remove(key);
      }
    },

    collectWaiting: (limit) =>
      [...entries]
        .flatMap(([key, entry]) =>
          entry.vectors.kind === 'waiting'
            ? [{ key, eventID: entry.eventID, text: entry.vectors.text }]
            : [],
        )
        .slice(0, limit),

    isCurrent: (key, eventID) => entries.get(key)?.eventID === eventID,

    setVectors: (key, eventID, vectors) => {
      const entry = entries.get(key);

      if (entry?.eventID !== eventID || entry.vectors.kind !== 'waiting') {
        return false;
      }

      vectorIndex.set(key, vectors);
      entries.set(key, { ...entry, vectors: { kind: 'ready' } });

      return true;
    },

    setFailed: (key, eventID) => {
      const entry = entries.get(key);

      if (entry?.eventID === eventID && entry.vectors.kind === 'waiting') {
        entries.set(key, { ...entry, vectors: { kind: 'failed' } });
      }
    },

    readHits: (request) => {
      const kept = new Map<string, boolean>();

      const isShown = (key: string): boolean => {
        const entry = entries.get(key);

        if (entry === undefined) {
          return false;
        }

        const known = kept.get(key);

        if (known !== undefined) {
          return known;
        }

        const isVisible = request.isVisible?.(entry.subject) ?? true;

        kept.set(key, isVisible);

        return isVisible;
      };

      const keywordMatches = options.keywords
        .readMatches(splitContentWords(request.text), {
          limit: Math.max(1, entries.size),
          minScore: request.minScore ?? 0,
          excludedWords: options.excludedWords,
        })
        .filter((found) => isShown(found.key))
        .slice(0, request.limit);

      const vectorMatches = match(request.query)
        .with({ kind: 'vector' }, (query) =>
          vectorIndex
            .readMatches(Int8Array.from(query.vector), {
              limit: Math.max(1, entries.size),
              minSimilarity: request.minSimilarity,
            })
            .filter((found) => isShown(found.key))
            .slice(0, request.limit),
        )
        .with({ kind: 'none' }, () => [])
        .exhaustive();

      const hits = collectMergedRankings(keywordMatches, vectorMatches)
        .slice(0, request.limit)
        .flatMap((ranked) => {
          const entry = entries.get(ranked.key);

          return entry === undefined ? [] : [toSearchHit(entry.subject, ranked)];
        });

      const hasWaiting = [...entries.values()].some((entry) => entry.vectors.kind === 'waiting');

      return { hits, ...pickSearchMode({ isVectoring, query: request.query, hasWaiting }) };
    },
  };
}

function toSubjectKey(subject: SubjectRef): string {
  return JSON.stringify([subject.type, subject.id]);
}

function toSearchHit(subject: SubjectRef, ranked: RankedMatch): SearchHit {
  return {
    subject,
    ...(ranked.score === undefined ? {} : { score: ranked.score }),
    ...(ranked.similarity === undefined ? {} : { similarity: ranked.similarity }),
  };
}
