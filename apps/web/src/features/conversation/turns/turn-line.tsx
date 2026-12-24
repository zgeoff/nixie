import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../../styled-system/css';
import { ReplyText } from '../../../system/text/reply-text.tsx';
import { RuleLine } from '../rule-line.tsx';
import type { Message } from '../types.ts';
import { formatRenewal } from './format-renewal.ts';
import { formatSummary } from './format-summary.ts';
import { RecordLine } from './record-line.tsx';
import { RemovalLine } from './removal-line.tsx';
import { ToolsLine } from './tools-line.tsx';
import type { TurnEntry } from './types.ts';

export interface TurnLineProps {
  readonly entry: TurnEntry;
  readonly messages: readonly Message[];
  readonly stoppedActionIDs: ReadonlySet<string>;
  readonly youID: string;
}

const item = css({ color: 'textMuted', fontSize: 'sm', overflowWrap: 'anywhere' });
const cut = css({ color: 'textMuted' });

// One line of a turn in the conversation's list.
export function TurnLine(props: TurnLineProps): ReactNode {
  return match(props.entry)
    .with({ kind: 'summary' }, (entry) => (
      <RuleLine label="summary">{formatSummary(entry.compaction)}</RuleLine>
    ))
    .with({ kind: 'renewal' }, (entry) => (
      <RuleLine label="context rebuilt">{formatRenewal(entry.reason)}</RuleLine>
    ))
    .with({ kind: 'tools' }, (entry) => (
      <li className={item}>
        <ToolsLine entry={entry} stoppedActionIDs={props.stoppedActionIDs} />
      </li>
    ))
    .with({ kind: 'cut' }, (entry) => (
      <li aria-label="unfinished reply" className={cut}>
        <strong className={css({ display: 'block', fontWeight: 'semibold' })}>
          nixie · unfinished
        </strong>
        <ReplyText text={entry.text} />
      </li>
    ))
    .with({ kind: 'end' }, (entry) => (
      <li className={item}>
        <p role="status">{entry.text}</p>
      </li>
    ))
    .with({ kind: 'forget' }, (entry) => (
      <li className={item}>
        <RemovalLine actionID={entry.record.id} messages={props.messages} youID={props.youID} />
      </li>
    ))
    .with({ kind: 'record' }, (entry) => (
      <li className={item}>
        <RecordLine record={entry.record} />
      </li>
    ))
    .exhaustive();
}
