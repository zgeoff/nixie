import { pickField } from '../../../system/utils/pick-field.ts';
import type { TranscriptRecord } from '../types.ts';
import type { Turn } from './types.ts';

interface TranscriptCall {
  readonly name: string;
  readonly input: TranscriptRecord;
  result?: TranscriptRecord;
}

// A provider can reuse a tool ID in the next answer. Walk a complete turn in log order, as
// agent.turns does, and show no words when any call disagrees with its record.
export function findTranscriptCall(
  records: readonly TranscriptRecord[],
  turn: Turn,
  index: number,
): TranscriptCall | null {
  const entries = records.filter((record) => record.turnID === turn.turnID);

  if (
    !entries.some((record) => record.kind === 'input') ||
    !entries.some((record) => record.kind === 'turn-ended')
  ) {
    return null;
  }

  const names = new Map<string, string>();
  const pending = new Map<string, TranscriptCall>();

  const calls: TranscriptCall[] = [];

  for (const entry of entries) {
    if (entry.kind === 'message') {
      const uses = entry.detail['toolUses'];

      if (!Array.isArray(uses)) {
        return null;
      }

      for (const use of uses) {
        const id = pickField(use, 'id');
        const name = pickField(use, 'name');

        if (typeof id !== 'string' || typeof name !== 'string') {
          return null;
        }

        names.set(id, name);
      }
    }

    const id = entry.detail['toolUseID'];

    if (typeof id !== 'string') {
      continue;
    }

    if (entry.kind === 'tool-use-input') {
      const name = names.get(id);

      if (name === undefined || pending.has(id)) {
        return null;
      }

      const call = { name, input: entry };

      pending.set(id, call);
      calls.push(call);
    }

    if (entry.kind === 'tool-use-ended') {
      const call = pending.get(id);

      if (call === undefined) {
        return null;
      }

      call.result = entry;

      pending.delete(id);
    }
  }

  const visible = calls.filter((call) => call.name !== 'turn_end_silently');

  if (visible.length !== turn.tools.length || pending.size > 0) {
    return null;
  }

  const matches = visible.every((call, position) => {
    const tool = turn.tools[position];

    return (
      tool?.name === call.name &&
      tool.outcome === call.result?.detail['outcome'] &&
      tool.actionID === (call.result?.detail['actionID'] ?? null)
    );
  });

  return matches ? (visible[index] ?? null) : null;
}
