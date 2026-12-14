import type { LogRecord } from '@heynixie/log/records';
import { inboxKinds, surroundingsCodec } from '@heynixie/tasks/inbox';
import type { SystemMessageType } from '@heynixie/wire/text';
import { capitalizeFirst, mintBlockID, renderSystemMessage } from '@heynixie/wire/text';
import { formatMessageTime } from '../message/format-message-time';
import { formatMessageWhen } from '../message/format-message-when';
import { pickMessageZone } from '../message/pick-message-zone';
import { splitDateParts } from '../message/split-date-parts';
import type { TaskMessageView } from '../task/render-task-message';
import { renderTaskMessage } from '../task/render-task-message';
import type { MessageTimeOptions } from '../types';
import { findSessionLabel } from '../utils/find-session-label';
import { renderAudioMarkers } from '../utils/render-audio-markers';
import { renderOwnerText } from '../utils/render-owner-text';
import { renderActionFailure } from './render-action-failure';
import type { ActionResultBlock } from './render-action-result';
import { renderApprovalAnswer } from './render-approval-answer';
import { renderLimitNotice } from './render-limit-notice';
import { renderMailWoke } from './render-mail-woke';
import { renderProposalDefer } from './render-proposal-defer';
import { renderProposalSettled } from './render-proposal-settled';
import { renderRecoveryNotice } from './render-recovery-notice';
import type { ReminderRead } from './render-reminder-notice';
import { renderReminderNotice } from './render-reminder-notice';

// What the inbox read fetched beside the record, for the kinds that show it.
interface RenderedExtras {
  readonly reminder?: ReminderRead | null;
  readonly result?: ActionResultBlock | null;
  readonly approvedAt?: Date | null;

  // what the read of a kind that a feature added fetched
  readonly kindExtra?: unknown;

  // the settlements that read as one note, the first of them being the record
  readonly settled?: readonly [LogRecord, ...LogRecord[]];
}

export function renderInboxMessage(
  record: LogRecord,
  times: MessageTimeOptions,
  view: TaskMessageView,
  extras: RenderedExtras = {},
): string {
  const reminder = extras.reminder ?? null;

  if (record.kind === surroundingsCodec.kind) {
    const choice = surroundingsCodec.decode(record.payload);
    const owner = capitalizeFirst(view.messaging.ownerName);

    return renderSystemMessage({
      type: 'events',
      at: formatMessageTime(record.recordedAt, null, times),
      body: choice.hasCompany ? `${owner} has company.` : `${owner} turned off ‘I have company’.`,
    });
  }

  if (record.kind === 'conversation.clock') {
    const zone = pickMessageZone(record.payload['zone'], times.defaultZone);
    const local = splitDateParts(times.now, zone);

    return `It's ${local.hour}:${local.minute}.`;
  }

  if (record.kind === 'owner_message') {
    return renderOwnerMessage(record, times, view.messaging.ownerName);
  }

  if (record.kind === 'task_message') {
    return renderTaskMessage(record, times, view);
  }

  if (record.kind === 'timer.fired') {
    return renderRecordMessage(record, 'timer', times);
  }

  if (record.kind === 'action.outcome') {
    return renderRecordMessage(record, 'outcome', times, {
      result: extras.result ?? null,
      approvedAt: extras.approvedAt ?? null,
    });
  }

  if (record.kind === 'task.limit_notice') {
    return renderLimitNotice(record, times);
  }

  if (record.kind === 'recovery.notice') {
    return renderRecoveryNotice(record, times);
  }

  const added = inboxKinds.byKind(record.kind);

  if (added !== null) {
    return added.render(record, {
      at: formatMessageTime(record.recordedAt, null, times),
      timeZone: times.defaultZone,
      ownerName: view.messaging.ownerName,
      mint: mintBlockID,
      extra: extras.kindExtra,
    });
  }

  if (record.kind === 'policy.action_answered') {
    return renderApprovalAnswer(record, times);
  }

  if (record.kind === 'trigger.mail_woke') {
    return renderMailWoke(record, times);
  }

  if (record.kind === 'trigger.fired' && reminder !== null) {
    return renderReminderNotice(record, times, reminder);
  }

  if (record.kind === 'proposals.settled') {
    return renderProposalSettled(extras.settled ?? [record], times);
  }

  if (record.kind === 'proposals.deferred' || record.kind === 'proposals.returned') {
    return renderProposalDefer(record, times);
  }

  return `A ${record.kind} record arrived: ${JSON.stringify(record.payload)}`;
}

// The session label of a message from a device you named shows beside its time.
function renderOwnerMessage(
  record: LogRecord,
  times: MessageTimeOptions,
  ownerName: string,
): string {
  const label = findSessionLabel(record);

  const attributes = [
    ['id', String(record.sequence)],
    ['from', ownerName],
    ['sent', formatMessageWhen(record, times)],
    ...(label === null ? [] : [['session', label]]),
  ];

  return [
    `<owner-message ${attributes.map(([name, value]) => `${name}="${escapeAttribute(value ?? '')}"`).join(' ')}>`,
    renderOwnerText(record),
    ...renderAudioMarkers(record),
    '</owner-message>',
  ].join('\n');
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
}

type RecordMessageType = Extract<SystemMessageType, 'timer' | 'outcome'>;

const recordSummaries = { timer: 'A timer fired', outcome: 'An action settled' } as const;

// What an outcome's message shows beside its record: the call's result, and when the owner approved
// the action.
interface OutcomeExtras {
  readonly result: ActionResultBlock | null;
  readonly approvedAt: Date | null;
}

function renderRecordMessage(
  record: LogRecord,
  type: RecordMessageType,
  times: MessageTimeOptions,
  extras: OutcomeExtras | null = null,
): string {
  const line = `[#${record.sequence}] ${recordSummaries[type]}: ${JSON.stringify(record.payload)}`;
  const failure = type === 'outcome' ? renderActionFailure(record) : null;
  const approvedAt = extras?.approvedAt ?? null;
  const result = extras?.result ?? null;

  const approved =
    approvedAt === null ? null : `Approved ${formatMessageTime(approvedAt, null, times)}.`;

  return renderSystemMessage({
    type,
    at: formatMessageTime(record.recordedAt, null, times),
    body: [
      line,
      ...(approved === null ? [] : [approved]),
      ...(failure === null ? [] : [failure]),
      ...(result === null ? [] : [result.text]),
    ].join('\n'),
  });
}
