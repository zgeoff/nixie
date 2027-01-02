import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { ReplyText } from '../../../system/text/reply-text.tsx';
import type { InboxID } from '../../../system/types.ts';
import { RuleLine } from '../rule-line.tsx';
import type { Message } from '../types.ts';
import { formatRenewal } from './format-renewal.ts';
import { RecordLine } from './record-line.tsx';
import { RemovalLine } from './removal-line.tsx';
import { SummaryLine } from './summary-line.tsx';
import { ToolsLine } from './tools-line.tsx';
import type { TurnEntry } from './types.ts';

export interface TurnLineProps {
  readonly entry: TurnEntry;
  readonly messages: readonly Message[];
  readonly youID: string;
  readonly threadID?: InboxID | undefined;

  // who wrote a line that names no agent
  readonly agentLabel?: string | undefined;
}

const item = css({ color: 'textMuted', fontSize: 'sm', overflowWrap: 'anywhere' });
const cut = css({ color: 'textMuted' });

// One line of a turn in the conversation's list.
export function TurnLine(props: TurnLineProps): ReactNode {
  return match(props.entry)
    .with({ kind: 'summary' }, (entry) => <SummaryLine entry={entry} />)
    .with({ kind: 'renewal' }, (entry) => (
      <RuleLine label="context rebuilt">{formatRenewal(entry.reason)}</RuleLine>
    ))
    .with({ kind: 'tools' }, (entry) => (
      <li className={item}>
        {entry.agentLabel === undefined ? null : <strong>{entry.agentLabel} </strong>}
        <ToolsLine entry={entry} threadID={props.threadID} />
      </li>
    ))
    .with({ kind: 'cut' }, (entry) => (
      <li aria-label="unfinished reply" className={cut}>
        <strong className={css({ display: 'block', fontWeight: 'semibold' })}>
          {entry.agentLabel ?? props.agentLabel ?? 'nixie'} · unfinished
        </strong>
        <ReplyText text={entry.text} />
      </li>
    ))
    .with({ kind: 'end' }, (entry) => (
      <li className={item}>
        <p role="status">
          {entry.agentLabel === undefined ? null : (
            <strong className={css({ display: 'block' })}>{entry.agentLabel}</strong>
          )}
          {entry.text}
        </p>
      </li>
    ))
    .with({ kind: 'forget' }, (entry) => (
      <li className={item}>
        <RemovalLine actionID={entry.record.id} messages={props.messages} youID={props.youID} />
      </li>
    ))
    .with({ kind: 'record' }, (entry) => (
      <li className={item}>
        {entry.agentLabel === undefined ? null : <strong>{entry.agentLabel}</strong>}
        <RecordLine record={entry.record} threadID={props.threadID} />
      </li>
    ))
    .exhaustive();
}
