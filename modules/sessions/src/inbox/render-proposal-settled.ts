import type { LogRecord } from '@heynixie/log/records';
import { addedProposalKinds, proposalsSettledCodec } from '@heynixie/proposals';
import { renderSystemMessage } from '@heynixie/wire/text';
import { formatMessageTime } from '../message/format-message-time';
import type { MessageTimeOptions } from '../types';

const familyNames: Readonly<Record<string, string>> = {
  action: 'action',
  memory: 'memory proposal',
  skill: 'skill write',
  rule_change: 'rule change',
  prompt: 'prompt override',
};

const outcomeWords = {
  approved: 'was approved',
  declined: 'was declined',
  lapsed: 'lapsed',
  withdrawn: 'was withdrawn',
} as const;

// The settlement of a proposal that the task's own call asked for, or that a task it started
// asked for. Each settlement that lands before the task's next wake reads as one line of one note.
export function renderProposalSettled(
  records: readonly [LogRecord, ...LogRecord[]],
  times: MessageTimeOptions,
): string {
  return renderSystemMessage({
    type: 'approval',
    at: formatMessageTime(records[0].recordedAt, null, times),
    body: records
      .map((record) => `[#${String(record.sequence)}] ${renderSettledLine(record)}`)
      .join('\n'),
  });
}

// One line of the note: who proposed it, what became of it, why, and what to do next.
export function renderSettledLine(record: LogRecord): string {
  const settled = proposalsSettledCodec.decode(record.payload);
  const reason = pickField(record, 'reason');
  const sentence = pickField(record, 'sentence');

  const family =
    familyNames[settled.family] ?? addedProposalKinds.findLabel(settled.family) ?? 'proposal';

  const outcome = outcomeWords[settled.outcome];

  const lead =
    settled.task === null
      ? `Your ${family} ${settled.shortID}${sentence === null ? '' : ` (${sentence})`} ${outcome}`
      : `The task ${settled.task} proposed ${family} ${settled.shortID}. It ${outcome}`;

  const why = settled.outcome === 'declined' && reason !== null ? `: ${reason}` : '.';
  const replaced = settled.replaced === null ? '' : ` It replaced ${settled.replaced}.`;
  const detail = settled.detail === null ? '' : ` ${capitalize(settled.detail)}.`;

  return `${lead}${why}${replaced}${detail}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function pickField(record: LogRecord, name: string): string | null {
  if (record.erasable.status !== 'readable') {
    return null;
  }

  const value = record.erasable.fields[name];

  return typeof value === 'string' && value !== '' ? value : null;
}
