import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import type { Actors } from '../actors/use-actors.ts';
import { formatSubject } from '../subjects/format-subject.ts';
import { useSubjectNames } from '../subjects/use-subject-names.ts';
import { ActionContents } from './action-contents.tsx';
import { collectUnnamedCredits } from './collect-unnamed-credits.ts';
import type { RulingLine } from './format-action-record.ts';
import { formatActionRecord } from './format-action-record.ts';
import type { ActionRecord } from './types.ts';

export interface ActionRowProps {
  readonly record: ActionRecord;
  readonly actors: Actors;
  readonly isOpenAtFirst?: boolean;
}

const row = css({
  display: 'grid',
  columnGap: { base: '2', md: '4' },
  gridTemplateColumns: { base: '4.5rem 1rem minmax(0,1fr)', md: '6rem 1.25rem minmax(0,1fr)' },
  overflowWrap: 'anywhere',
});

const muted = css({ color: 'textMuted', fontSize: 'sm' });

const time = css({
  color: 'textMuted',
  fontSize: { base: 'xs', md: 'sm' },
  textAlign: 'end',
  paddingTop: '3.5',
  fontVariantNumeric: 'tabular-nums',
});

const marker = css({
  alignItems: 'center',
  display: 'flex',
  flexDirection: 'column',
  paddingTop: '4',
  gap: '2',
  'li:not(:last-child) > &': {
    _after: {
      content: '""',
      backgroundColor: 'border',
      width: '1px',
      flex: '1',
      marginBottom: '-3',
    },
  },
});

const body = css({ minWidth: '0', paddingBlock: '3' });

const opener = css({
  cursor: 'pointer',
  display: 'block',
  fontFamily: 'name',
  fontSize: { base: 'md', md: 'lg' },
  fontWeight: 'semibold',
  marginBottom: '1',
  textAlign: 'start',
  _after: { content: '"  ›"', color: 'textMuted' },
  _expanded: { _after: { content: '"  ⌄"' } },
  _hover: { textDecoration: 'underline', textUnderlineOffset: '3px' },
});

const opened = css({
  backgroundColor: 'surface',
  borderRadius: '2xl',
  fontSize: 'sm',
  marginTop: '3',
  marginInlineStart: { base: '-6rem', md: '0' },
  padding: '4',
  '& pre': { backgroundColor: 'canvas', borderRadius: 'lg', padding: '3' },
});

// One action in the activity list, with each ruling and the items it credits by name. Its words are
// the button that opens it, and what it was given and returned loads only then.
export function ActionRow(props: ActionRowProps): ReactNode {
  const line = formatActionRecord(props.record, props.actors.youID, props.actors.labels);
  const causes = useSubjectNames(props.record.cause);
  const [isOpen, setOpen] = useState(props.isOpenAtFirst ?? false);

  const causeNames = [
    ...new Set(
      causes.filter((name, index) => {
        const subject = props.record.cause[index];

        return isOpen || (subject !== undefined && name !== formatSubject(subject));
      }),
    ),
  ];

  const date = new Date(props.record.atMs);

  return (
    <li className={row}>
      <time className={time} dateTime={date.toISOString()} title={date.toLocaleString()}>
        {date.toLocaleTimeString(undefined, { timeStyle: 'short' })}
        <br />
        {date.toLocaleDateString(undefined, { dateStyle: 'short' })}
      </time>
      <span className={marker} aria-hidden="true">
        <span
          className={css({
            backgroundColor: props.record.result === 'asked' ? 'bright.pink' : 'bright.sky',
            borderWidth: '1.5px',
            borderStyle: 'solid',
            borderColor: 'border.block',
            borderRadius: 'full',
            width: 'full',
            height: '3',
            flexShrink: '0',
          })}
        />
      </span>
      <div className={body}>
        <button
          aria-expanded={isOpen}
          className={opener}
          onClick={() => {
            setOpen(!isOpen);
          }}
          type="button"
        >
          {line.what}
        </button>
        <span className={muted}>{line.who}</span>
        {causeNames.length === 0 ? null : (
          <span className={muted}> · for {causeNames.join(', then ')}</span>
        )}
        {isOpen
          ? line.rulings.map((ruling, index) => <RulingText key={index} ruling={ruling} />)
          : [...new Set(line.rulings.map((ruling) => ruling.verdict))].map((verdict) => (
              <span className={muted} key={verdict}>
                {' '}
                · {verdict}
              </span>
            ))}
        {isOpen ? (
          <div className={opened}>
            <ActionContents
              actionID={props.record.id}
              operation={props.record.operation}
              shows="input-and-result"
              summary={props.record.summary}
            />
          </div>
        ) : null}
      </div>
    </li>
  );
}

interface RulingTextProps {
  readonly ruling: RulingLine;
}

function RulingText(props: RulingTextProps): ReactNode {
  const names = useSubjectNames(props.ruling.credits);
  const credits = collectUnnamedCredits(props.ruling.text, names);

  return (
    <span className={muted}>
      {' '}
      · {props.ruling.verdict}
      {props.ruling.text === '' ? '' : `: ${props.ruling.text}`}
      {credits.length === 0 ? null : <> (because of {credits.join(', ')})</>}
    </span>
  );
}
