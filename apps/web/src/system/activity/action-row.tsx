import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import type { Actors } from '../actors/use-actors.ts';
import { useSubjectNames } from '../subjects/use-subject-names.ts';
import type { RulingLine } from './format-action-record.ts';
import { formatActionRecord } from './format-action-record.ts';
import type { ActionRecord } from './types.ts';

export interface ActionRowProps {
  readonly record: ActionRecord;
  readonly actors: Actors;
}

const row = css({
  borderBottomWidth: '1px',
  display: 'grid',
  gap: '1',
  gridTemplateColumns: { base: '1fr', md: '10rem 6rem 1fr' },
  overflowWrap: 'anywhere',
  paddingBlock: '2',
});

const muted = css({ color: 'textMuted' });

// One action in the activity list, with each ruling and the items it credits by name.
export function ActionRow(props: ActionRowProps): ReactNode {
  const line = formatActionRecord(props.record, props.actors.youID, props.actors.labels);
  const causeNames = useSubjectNames(props.record.cause);

  return (
    <li className={row}>
      <time className={muted} dateTime={new Date(props.record.atMs).toISOString()}>
        {new Date(props.record.atMs).toLocaleString(undefined, {
          dateStyle: 'short',
          timeStyle: 'medium',
        })}
      </time>
      <span>{line.who}</span>
      <span>
        {line.what}
        {causeNames.length === 0 ? null : (
          <span className={muted}> · from {causeNames.join(', then ')}</span>
        )}
        {line.marks.length === 0 ? null : <span className={muted}> · {line.marks.join(', ')}</span>}
        {line.rulings.map((ruling, index) => (
          <RulingText key={index} ruling={ruling} />
        ))}
      </span>
    </li>
  );
}

interface RulingTextProps {
  readonly ruling: RulingLine;
}

function RulingText(props: RulingTextProps): ReactNode {
  const credits = useSubjectNames(props.ruling.credits);

  return (
    <span className={muted}>
      {' '}
      · {props.ruling.verdict}
      {props.ruling.text === '' ? '' : `: ${props.ruling.text}`}
      {credits.length === 0 ? null : <> (because of {credits.join(', ')})</>}
    </span>
  );
}
