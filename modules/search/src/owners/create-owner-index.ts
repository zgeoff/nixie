import type { EventEnvelope, ProjectedEvent, SubjectRef } from '@heynixie/events';
import { match } from 'ts-pattern';
import { collectMergedRankings } from '../ranking/collect-merged-rankings.ts';
import type { RankedMatch } from '../ranking/collect-merged-rankings.ts';
import { createVectorIndex } from '../ranking/create-vector-index.ts';
import { splitContentWords } from '../ranking/split-content-words.ts';
import { splitWords } from '../ranking/split-words.ts';
import { pickSearchMode } from '../search-modes/pick-search-mode.ts';
import type {
  KeywordIndex,
  KeywordMatch,
  SearchDeclaration,
  SearchHit,
  SearchRequest,
  SearchResult,
  SearchText,
} from '../types.ts';

// What the subject's current source gives the vector index.
type VectorState =
  | { readonly kind: 'none' }
  | { readonly kind: 'waiting'; readonly texts: readonly string[] }
  | { readonly kind: 'failed' }
  | { readonly kind: 'ready' };

interface SubjectEntry {
  readonly subject: SubjectRef;
  readonly seq: number;
  readonly eventID: string;

  // The keyword index's key for each of the source's texts.
  readonly keywordKeys: readonly string[];
  readonly vectors: VectorState;
}

interface WaitingText {
  readonly key: string;
  readonly eventID: string;
  readonly texts: readonly string[];
}

export interface OwnerIndexOptions {
  readonly declarations: readonly SearchDeclaration[];
  readonly keywords: KeywordIndex;

  // False with no encoder wired, so no text waits for vectors that never come.
  readonly hasEncoder: boolean;
  readonly excludedWords: readonly string[];
  readonly keepsFunctionWords: boolean;
}

export interface OwnerIndex {
  readonly isVectoring: boolean;
  readonly apply: (event: ProjectedEvent) => void;
  readonly forget: (envelope: EventEnvelope) => void;

  // Drops every subject. A keyword index that fails to give up its words can't put them in a hit,
  // because a hit needs the subject.
  readonly clear: () => void;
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
  const split = options.keepsFunctionWords ? splitWords : splitContentWords;

  const isVectoring =
    options.hasEncoder &&
    options.declarations.some((declaration) => declaration.vectors !== undefined);

  const countKeywordKeys = () =>
    [...entries.values()].reduce((count, entry) => count + entry.keywordKeys.length, 0);

  const removeKeywords = (key: string) => {
    for (const keywordKey of entries.get(key)?.keywordKeys ?? []) {
      options.keywords.remove(keywordKey);
    }
  };

  const remove = (key: string) => {
    removeKeywords(key);

    vectorIndex.remove(key);
    entries.delete(key);
  };

  return {
    isVectoring,
    apply: (event) => {
      const declaration = declarations.get(event.kind);
      const keywordTexts = toTexts(declaration?.keywords?.(event.data, event.clear) ?? null);

      const vectorTexts = isVectoring
        ? toTexts(declaration?.vectors?.(event.data, event.clear) ?? null)
        : null;

      if (keywordTexts === null && vectorTexts === null) {
        return;
      }

      const key = toSubjectKey(event.subject);

      removeKeywords(key);

      // Each text gets an entry of its own, so the words of two texts never add up to one match.
      const keywordKeys = (keywordTexts ?? []).map((_, place) => toTextKey(key, place));

      for (const [place, text] of (keywordTexts ?? []).entries()) {
        options.keywords.set(toTextKey(key, place), split(text));
      }

      vectorIndex.remove(key);

      entries.set(key, {
        subject: event.subject,
        seq: event.seq,
        eventID: event.eventID,
        keywordKeys,
        vectors:
          vectorTexts === null || vectorTexts.length === 0
            ? { kind: 'none' }
            : { kind: 'waiting', texts: vectorTexts },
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

    clear: () => {
      const keywordKeys = [...entries.values()].flatMap((entry) => entry.keywordKeys);

      for (const key of entries.keys()) {
        vectorIndex.remove(key);
      }

      entries.clear();

      for (const keywordKey of keywordKeys) {
        try {
          options.keywords.remove(keywordKey);
        } catch {
          // the subject is gone, so no hit can come from these words
        }
      }
    },

    collectWaiting: (limit) =>
      [...entries]
        .flatMap(([key, entry]) =>
          entry.vectors.kind === 'waiting'
            ? [{ key, eventID: entry.eventID, texts: entry.vectors.texts }]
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

      const keywordLimit = Math.max(1, countKeywordKeys());

      const textMatches = options.keywords.readMatches(split(request.text), {
        limit: keywordLimit,
        minScore: request.minScore ?? 0,
        excludedWords: options.excludedWords,
        ...(request.isEveryWord === true ? { isEveryWord: true } : {}),
      });

      const keywordMatches = pickBestTexts(textMatches)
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

      // A subject the owner hides can't be found, so its missing vector leaves no result short.
      const documents = [...entries];

      const hasWaiting = documents.some(
        ([key, entry]) => entry.vectors.kind === 'waiting' && isShown(key),
      );

      const hasFailedDocuments =
        request.query.kind === 'vector' &&
        documents.some(([key, entry]) => entry.vectors.kind === 'failed' && isShown(key));

      return {
        hits,
        ...pickSearchMode({ isVectoring, query: request.query, hasWaiting }),
        ...(hasFailedDocuments ? { hasFailedDocuments } : {}),
      };
    },
  };
}

function toTexts(text: SearchText): readonly string[] | null {
  if (text === null) {
    return null;
  }

  return typeof text === 'string' ? [text] : text;
}

function toSubjectKey(subject: SubjectRef): string {
  return JSON.stringify([subject.type, subject.id]);
}

// The place holds no #, so the last # in a text key ends its subject key.
function toTextKey(subjectKey: string, place: number): string {
  return `${subjectKey}#${String(place)}`;
}

// The matches come best first, so a subject's first is its best.
function pickBestTexts(matches: readonly KeywordMatch[]): readonly KeywordMatch[] {
  const best = new Map<string, KeywordMatch>();

  for (const found of matches) {
    const key = found.key.slice(0, found.key.lastIndexOf('#'));

    if (!best.has(key)) {
      best.set(key, { key, score: found.score });
    }
  }

  return [...best.values()];
}

function toSearchHit(subject: SubjectRef, ranked: RankedMatch): SearchHit {
  return {
    subject,
    ...(ranked.score === undefined ? {} : { score: ranked.score }),
    ...(ranked.similarity === undefined ? {} : { similarity: ranked.similarity }),
  };
}
