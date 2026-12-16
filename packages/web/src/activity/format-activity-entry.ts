import { match } from 'ts-pattern';
import type { ActivityEntry } from '../types.ts';

export interface ActivityLine {
  readonly who: string;
  readonly what: string;
  readonly subject: string;
  readonly marks: readonly string[];
}

// One entry of the log as plain words. The log holds no words of the owner's or the model's, so
// the line shows the kind, the operation and the outcome that the event records in the clear.
export function formatActivityEntry(entry: ActivityEntry): ActivityLine {
  const what = entry.operation === null ? entry.kind : `${entry.kind} · ${entry.operation}`;

  return {
    who: match(entry.actor)
      .with('owner', () => 'You')
      .with('assistant', () => 'nixie')
      .with('system', () => 'nixie itself')
      .with('unknown', () => 'unknown')
      .exhaustive(),
    what: entry.outcome === null ? what : `${what} → ${entry.outcome}`,
    subject: `${entry.subject.type} ${entry.subject.id}`,
    marks: [
      ...(entry.origin === 'imported' ? ['imported'] : []),
      ...(entry.erased ? ['erased'] : []),
    ],
  };
}
