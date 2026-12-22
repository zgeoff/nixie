import type { SessionStart } from '../types';
import type { StatusEntry } from './build-status-registry';

export function buildStartStatus(): StatusEntry {
  return {
    name: 'start',
    read: (facts) =>
      Promise.resolve({ value: pickStartName(facts.start), text: renderStartLine(facts.start) }),
  };
}

function pickStartName(start: SessionStart): string {
  return start.kind === 'rebuild' ? `rebuild:${start.reason ?? 'unkept'}` : start.kind;
}

const historyLine = 'Earlier history is in the event log.';

type RebuildReason = NonNullable<Extract<SessionStart, { kind: 'rebuild' }>['reason']>;

const rebuildLines: Readonly<Record<RebuildReason, string>> = {
  lost: 'Your context was rebuilt.',
  persona: 'Start: a rebuild, because the persona changed after the earlier session opened.',
  forget: 'Your context was rebuilt after a forget.',
  overflow:
    "Your context was rebuilt because the last request overflowed the model's window, so it holds no tool result of this turn.",
};

function renderStartLine(start: SessionStart): string {
  if (start.kind === 'first') {
    return `Start: a new session. ${historyLine}`;
  }

  if (start.kind === 'compaction') {
    return `You wrote the summary below before compaction. ${historyLine}`;
  }

  const line = rebuildLines[start.reason ?? 'lost'];

  return `${line} ${historyLine}`;
}
