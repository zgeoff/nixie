import type { TranscriptRecord } from '../types.ts';
import type { Turn } from './types.ts';

export interface TurnPart {
  readonly kind: 'model' | 'other' | 'tool';
  readonly key: string;
  readonly name: string;
  readonly durationMs: number;
  readonly outcome: string;
  readonly actionID: string | null;
}

interface PartStart {
  readonly kind: 'model' | 'tool';
  readonly name: string;
  readonly record: TranscriptRecord;
}

// An answer ends its request, and only a request that got none has an end of its own.
const END_KINDS: ReadonlySet<string> = new Set(['message', 'request-ended', 'tool-use-ended']);

// What a turn spent its time on, in order: each request to the model and each tool whose start and end
// the transcript records, and what passed around them. None when it times no request and no tool.
export function collectTurnParts(
  records: readonly TranscriptRecord[],
  turn: Pick<Turn, 'turnID' | 'startedAtMs' | 'endedAtMs'>,
): readonly TurnPart[] {
  const open = new Map<string, PartStart>();

  const parts: TurnPart[] = [];
  let doneAtMs = turn.startedAtMs;

  for (const record of records) {
    if (record.turnID !== turn.turnID) {
      continue;
    }

    const id = record.detail['requestID'] ?? record.detail['toolUseID'];
    const key = String(id);

    if (record.kind === 'request-started') {
      open.set(key, { kind: 'model', name: 'Model', record });
    }

    if (record.kind === 'tool-use-started') {
      open.set(key, { kind: 'tool', name: String(record.detail['name']), record });
    }

    const start = open.get(key);

    if (!END_KINDS.has(record.kind) || start === undefined) {
      continue;
    }

    const outcome = record.detail['outcome'];
    const actionID = record.detail['actionID'];

    open.delete(key);
    parts.push(...buildGap(doneAtMs, start.record.atMs));

    doneAtMs = Math.max(doneAtMs, record.atMs);

    parts.push({
      kind: start.kind,
      key: start.record.eventID,
      name: start.name,
      durationMs: Math.max(0, record.atMs - start.record.atMs),
      outcome: typeof outcome === 'string' ? outcome : 'done',
      actionID: typeof actionID === 'string' ? actionID : null,
    });
  }

  return parts.length === 0 ? [] : [...parts, ...buildGap(doneAtMs, turn.endedAtMs ?? doneAtMs)];
}

function buildGap(fromMs: number, toMs: number): readonly TurnPart[] {
  return toMs <= fromMs
    ? []
    : [
        {
          kind: 'other',
          key: `after-${String(fromMs)}`,
          name: 'Other',
          durationMs: toMs - fromMs,
          outcome: 'done',
          actionID: null,
        },
      ];
}
