import type { V1FinishedErasure } from '../types.ts';

// A missing key is `forgotten`, `discarded` as routine cleanup, or `lost` with neither behind it; the
// import keeps a lost record's place and lists it. It refuses a `contradicted` key, present after v1
// forgot its record, so an older keys.db cannot bring forgotten content back.
export type KeyState =
  | { readonly kind: 'present' }
  | { readonly kind: 'contradicted' }
  | { readonly kind: 'forgotten'; readonly erasedAtMs: number }
  | { readonly kind: 'discarded' }
  | { readonly kind: 'lost' };

export interface SealedRecordKey {
  readonly sequence: number;
  readonly kind: string;
  readonly thread: string | null;
  readonly keyID: string;
}

export interface ExpiredKey {
  readonly keyID: string;
  readonly startedSequence: number;
}

// A finished forget from the release before erasures: a `record.forgotten` record.
export interface LegacyForget {
  readonly recordSequence: number;
  readonly sequence: number;
  readonly atMs: number;
}

// A v1 record after which v1 removes a thread's transcript or summary keys as routine work.
interface SessionMark {
  readonly kind: string;
  readonly thread: string | null;
  readonly sequence: number;
}

export interface KeyEvidence {
  readonly presentKeyIDs: ReadonlySet<string>;
  readonly erasures: readonly V1FinishedErasure[];
  readonly expiredKeys: readonly ExpiredKey[];
  readonly legacyForgets: readonly LegacyForget[];
  readonly sessionMarks: readonly SessionMark[];

  // The thread of every v1 record, by sequence.
  readonly threads: ReadonlyMap<number, string | null>;
}

export function collectKeyStates(
  records: readonly SealedRecordKey[],
  evidence: KeyEvidence,
): ReadonlyMap<number, KeyState> {
  return new Map(
    records.map((record): [number, KeyState] => [record.sequence, pickKeyState(record, evidence)]),
  );
}

function pickKeyState(record: SealedRecordKey, evidence: KeyEvidence): KeyState {
  const times = collectForgetTimes(record, evidence);

  if (evidence.presentKeyIDs.has(record.keyID)) {
    return times.length > 0 ? { kind: 'contradicted' } : { kind: 'present' };
  }

  if (times.length > 0) {
    return { kind: 'forgotten', erasedAtMs: Math.min(...times) };
  }

  if (isRoutinelyRemoved(record, evidence)) {
    return { kind: 'discarded' };
  }

  return { kind: 'lost' };
}

// The times of every finished v1 forget that removed this record's key.
function collectForgetTimes(record: SealedRecordKey, evidence: KeyEvidence): number[] {
  // An erasure explains only a record written before it finished.
  const erasures = evidence.erasures.filter(
    (erasure) => record.sequence < erasure.finishedSequence,
  );

  const expiredStarts = new Set(
    evidence.expiredKeys
      .filter((expired) => expired.keyID === record.keyID)
      .map((expired) => expired.startedSequence),
  );

  return [
    ...erasures
      .filter(
        (erasure) => isCoveredBy(record, erasure) || expiredStarts.has(erasure.startedSequence),
      )
      .map((erasure) => erasure.finishedAtMs),
    ...evidence.legacyForgets
      .filter(
        (forget) => forget.recordSequence === record.sequence && forget.sequence > record.sequence,
      )
      .map((forget) => forget.atMs),
  ];
}

function isCoveredBy(record: SealedRecordKey, erasure: V1FinishedErasure): boolean {
  return (
    erasure.keyIDs.includes(record.keyID) ||
    (erasure.keyThread !== null && erasure.keyThread === record.thread) ||
    (erasure.keyFamily !== null &&
      (record.keyID === erasure.keyFamily || record.keyID.startsWith(`${erasure.keyFamily}/`)))
  );
}

// v1 removes transcript keys on a thread before each new transcript opens and when it invalidates
// the thread's session, and summary keys when it invalidates the session or when an erasure cleans
// the sessions of a record on the same thread.
const transcriptKinds: ReadonlySet<string> = new Set([
  'model.transcript_opened',
  'model.input_added',
  'model.message',
  'model.request_ended',
]);

function isRoutinelyRemoved(record: SealedRecordKey, evidence: KeyEvidence): boolean {
  const later = evidence.sessionMarks.filter(
    (mark) => mark.thread === record.thread && mark.sequence > record.sequence,
  );

  if (transcriptKinds.has(record.kind)) {
    return later.length > 0;
  }

  if (record.kind === 'model.session_summarized') {
    return (
      later.some((mark) => mark.kind === 'model.session_invalidated') ||
      (record.thread !== null &&
        evidence.erasures.some(
          (erasure) =>
            erasure.startedSequence > record.sequence &&
            erasure.cleanupSequences.some(
              (sequence) => evidence.threads.get(sequence) === record.thread,
            ),
        ))
    );
  }

  return false;
}
