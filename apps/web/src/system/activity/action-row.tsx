import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import type { Actors } from '../actors/use-actors.ts';
import { useSubjectNames } from '../subjects/use-subject-names.ts';
import { ActionContents } from './action-contents.tsx';
import { collectUnnamedCredits } from './collect-unnamed-credits.ts';
import type { RulingLine } from './format-action-record.ts';
import { formatActionRecord } from './format-action-record.ts';
import type { ActionRecord } from './types.ts';

export interface ActionRowProps {
  readonly record: ActionRecord;
  readonly actors: Actors;

  // The page came for this one action, so it shows what the action held at once.
  readonly isOpenAtFirst?: boolean;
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

const opener = css({
  cursor: 'pointer',
  textAlign: 'start',
  _before: { content: '"▸ "' },
  _expanded: { _before: { content: '"▾ "' } },
  _hover: { textDecoration: 'underline' },
});

const opened = css({ gridColumn: '1 / -1', minWidth: '0' });

// One action in the activity list, with each ruling and the items it credits by name. Its words are
// the button that opens it, and what it was given and returned loads only then.
export function ActionRow(props: ActionRowProps): ReactNode {
  const line = formatActionRecord(props.record, props.actors.youID, props.actors.labels);
  const causes = useSubjectNames(props.record.cause);
  const causeNames = [...new Set(causes)];
  const [isOpen, setOpen] = useState(props.isOpenAtFirst ?? false);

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
        {causeNames.length === 0 ? null : (
          <span className={muted}> · for {causeNames.join(', then ')}</span>
        )}
        {line.marks.length === 0 ? null : <span className={muted}> · {line.marks.join(', ')}</span>}
        {line.rulings.map((ruling, index) => (
          <RulingText key={index} ruling={ruling} />
        ))}
      </span>
      {isOpen ? (
        <div className={opened}>
          <ActionContents actionID={props.record.id} shows="input-and-result" />
        </div>
      ) : null}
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
