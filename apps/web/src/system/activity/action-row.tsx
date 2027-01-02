import { Disclosure, Dot, RowToggle } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { Actors } from '../actors/use-actors.ts';
import { formatSubject } from '../subjects/format-subject.ts';
import { useSubjectNames } from '../subjects/use-subject-names.ts';
import { ActionContents } from './action-contents.tsx';
import { collectUnnamedCredits } from './collect-unnamed-credits.ts';
import type { RulingLine } from './format-action-record.ts';
import { formatActionRecord } from './format-action-record.ts';
import { pickActionTone } from './pick-action-tone.ts';
import type { ActionRecord } from './types.ts';

export interface ActionRowProps {
  readonly previousAtMs?: number | undefined;
  readonly record: ActionRecord;
  readonly actors: Actors;
  readonly isOpenAtFirst?: boolean;
}

const dayHeading = css({
  gridColumn: '1 / -1',
  textStyle: 'menuGroup',
  color: 'text.muted',
  paddingBlock: '2',
  'li:not(:first-child) > &': {
    marginTop: '4',
    borderTopWidth: '1px',
    borderColor: 'border.hairline',
  },
});

const row = css({
  display: 'grid',
  columnGap: { base: '2', md: '4' },
  gridTemplateColumns: { base: '4.5rem 1rem minmax(0,1fr)', md: '6rem 1.25rem minmax(0,1fr)' },
  overflowWrap: 'anywhere',
});

const facts = css({ color: 'text.muted', textStyle: 'note' });

const time = css({
  color: 'text.muted',
  textStyle: 'note',
  textAlign: 'end',
  paddingTop: '4',
  fontVariantNumeric: 'tabular-nums',
});

const marker = css({
  alignItems: 'center',
  display: 'flex',
  flexDirection: 'column',
  paddingTop: '5',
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

const body = css({ minWidth: '0', paddingBottom: '4', paddingTop: '1' });
const title = css({ fontSize: { base: '16px', md: '18px' }, textStyle: 'panelTitle' });

const opened = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'panel',
  textStyle: 'reason',
  marginTop: '3',
  marginInlineStart: { base: '-6.5rem', md: '0' },
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  gap: '3',
  '& a': { justifySelf: 'start' },
  padding: '4',
  '& pre': { backgroundColor: 'canvas' },
});

// One action in the activity list, with each ruling and the items it credits by name. Its words are
// the button that opens it, and what it was given and returned loads only then.
export function ActionRow(props: ActionRowProps): ReactNode {
  const line = formatActionRecord(props.record, props.actors.youID, props.actors.labels);
  const causes = useSubjectNames(props.record.cause);
  const [isOpen, setOpen] = useState(props.isOpenAtFirst ?? false);

  const named = causes.filter((name, index) => {
    const subject = props.record.cause[index];

    return subject !== undefined && name !== formatSubject(subject);
  });

  const causeNames = [...new Set(named)];

  const date = new Date(props.record.atMs);

  const startsDay =
    props.previousAtMs === undefined ||
    new Date(props.previousAtMs).toDateString() !== date.toDateString();

  return (
    <li className={row}>
      {startsDay ? (
        <h2 className={dayHeading}>
          {date.toLocaleDateString(undefined, {
            weekday: 'short',
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          })}
        </h2>
      ) : null}
      <time className={time} dateTime={date.toISOString()} title={date.toLocaleString()}>
        {date.toLocaleTimeString(undefined, { timeStyle: 'short' })}
      </time>
      <span className={marker} aria-hidden="true">
        <Dot tone={pickActionTone(props.record)} />
      </span>
      <div className={body}>
        <div className={title}>
          <RowToggle isOpen={isOpen} onToggle={setOpen}>
            {line.what}
          </RowToggle>
        </div>
        <div className={facts}>
          <span className={css({ color: 'text', textStyle: 'noteStrong' })}>{line.who}</span>
          {causeNames.length === 0 ? null : <span> · for {causeNames.join(', then ')}</span>}
          {isOpen
            ? line.rulings.map((ruling, index) => <RulingText key={index} ruling={ruling} />)
            : [...new Set(line.rulings.map((ruling) => ruling.verdict))].map((verdict) => (
                <span key={verdict}> · {verdict}</span>
              ))}
        </div>
        {isOpen ? (
          <div className={opened}>
            {props.record.cause.length === 0 ? null : (
              <Disclosure label="Related records">
                <ol>
                  {props.record.cause.map((subject, index) => (
                    <li key={index}>{formatSubject(subject)}</li>
                  ))}
                </ol>
              </Disclosure>
            )}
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
    <span>
      {' '}
      · {props.ruling.verdict}
      {props.ruling.text === '' ? '' : `: ${props.ruling.text}`}
      {credits.length === 0 ? null : <> (because of {credits.join(', ')})</>}
    </span>
  );
}
