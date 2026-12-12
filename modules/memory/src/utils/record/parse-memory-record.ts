import { erasureFinishedCodec, erasureStartedCodec } from '@heynixie/log/erasure';
import type { ContentSource, EnvelopeRecord, JSONObject } from '@heynixie/log/records';
import { z } from 'zod';
import type {
  MemoryChange,
  MemoryOrigin,
  MemorySource,
  QuoteEvidence,
  VersionState,
} from '../../types';
import { memorySourceSchema } from '../parse-sources';

const quoteEvidence = z.strictObject({
  recordSequence: z.int(),
  start: z.int(),
  end: z.int(),
});

const versionAdded = z.strictObject({
  itemID: z.string(),
  version: z.int().min(1),
  change: z.enum(['created', 'edited', 'retired', 'restored', 'undone']),
  state: z.enum(['active', 'retired']),
  sealed: z.base64(),
  evidence: quoteEvidence.nullable(),
  intentEvidence: quoteEvidence.nullable(),
  origin: z.enum(['owner', 'conversation', 'task', 'lapse']),
  source: z.enum(['owner', 'owner_data', 'untrusted']),
  taskID: z.string().nullable(),
  proposalID: z.string().nullable(),
  checks: z.record(z.string(), z.json()).nullable(),

  model: z.string().nullable().default(null),
  noticeKey: z.string().nullable().default(null),

  shortID: z.string().nullable().default(null),

  until: z.int().nullable().default(null),

  sources: z.array(memorySourceSchema).default([]),
});

const pinned = z.strictObject({ itemID: z.string(), isPinned: z.boolean() });

const forgetStarted = z.strictObject({
  itemID: z.string(),
  version: z.int().min(1),

  evidenceSequences: z.array(z.int()).default([]),
});

const forgotten = z.strictObject({ itemID: z.string() });

interface VersionAddedRecord {
  readonly kind: 'memory.version_added';
  readonly itemID: string;
  readonly version: number;
  readonly change: MemoryChange;
  readonly state: VersionState;
  readonly sealed: string;
  readonly evidence: QuoteEvidence | null;
  readonly intentEvidence: QuoteEvidence | null;
  readonly origin: MemoryOrigin;
  readonly source: ContentSource;
  readonly taskID: string | null;
  readonly proposalID: string | null;
  readonly checks: JSONObject | null;
  readonly model: string | null;

  readonly noticeKey: string | null;

  readonly shortID: string | null;

  readonly until: number | null;

  readonly sources: readonly MemorySource[];
}

export type MemoryRecord =
  | VersionAddedRecord
  | { readonly kind: 'memory.pinned'; readonly itemID: string; readonly isPinned: boolean }
  | {
      readonly kind: 'memory.forget_started';
      readonly itemID: string;
      readonly version: number;
      readonly evidenceSequences: readonly number[];
    }
  | { readonly kind: 'memory.forgotten'; readonly itemID: string }
  | {
      readonly kind: 'memory.erasure_started';
      readonly itemID: string;
      readonly version: number | null;
    }
  | { readonly kind: 'memory.erasure_finished'; readonly itemID: string };

export function parseMemoryRecord(record: EnvelopeRecord): MemoryRecord | null {
  if (record.kind === 'memory.version_added') {
    return { kind: record.kind, ...versionAdded.parse(record.payload) };
  }

  if (record.kind === 'memory.pinned') {
    return { kind: record.kind, ...pinned.parse(record.payload) };
  }

  if (record.kind === 'memory.forget_started') {
    return { kind: record.kind, ...forgetStarted.parse(record.payload) };
  }

  if (record.kind === 'memory.forgotten') {
    return { kind: record.kind, ...forgotten.parse(record.payload) };
  }

  if (record.kind === erasureStartedCodec.kind) {
    const started = erasureStartedCodec.decode(record.payload);

    return started.kind === 'memory_item'
      ? { kind: 'memory.erasure_started', itemID: started.targetID, version: started.version }
      : null;
  }

  if (record.kind === erasureFinishedCodec.kind) {
    const finished = erasureFinishedCodec.decode(record.payload);

    return finished.kind === 'memory_item'
      ? { kind: 'memory.erasure_finished', itemID: finished.targetID }
      : null;
  }

  return null;
}
