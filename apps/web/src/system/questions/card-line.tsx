import { Note, RowToggle, TickBox } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { ShownTime } from '../shell/shown-time.tsx';
import type { Question } from './types.ts';

interface CardSelection {
  readonly isSelected: boolean;
  readonly isDisabled: boolean;
  readonly onSelect: (isSelected: boolean) => void;
}

// How a card stands in a list: as one line that opens to the rest.
export interface CardFold {
  readonly isOpen: boolean;
  readonly onToggle: () => void;

  // the checkbox of a card that can be approved with others. Left out for any other card.
  readonly selection?: CardSelection;
}

export interface CardLineProps {
  readonly sentence: string;
  readonly asker: string;
  readonly question: Question;
  readonly isWaiting: boolean;
  readonly isPutOff: boolean;
  readonly fold: CardFold;
}

const line = css({
  alignItems: 'center',
  columnGap: '3',
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  '&[data-selectable]': { gridTemplateColumns: 'auto minmax(0, 1fr)' },
  '& > p': { gridColumnEnd: '-1' },
});

export function CardLine(props: CardLineProps): ReactNode {
  const selection = props.fold.selection;

  return (
    <div className={line} data-selectable={selection === undefined ? undefined : ''}>
      {selection === undefined ? null : (
        <TickBox
          disabled={selection.isDisabled}
          isTicked={selection.isSelected}
          label={`Select: ${props.sentence}`}
          onTick={selection.onSelect}
        />
      )}
      <div className={css({ minWidth: '0', textStyle: 'waitingTitle' })}>
        <RowToggle isOpen={props.fold.isOpen} onToggle={props.fold.onToggle}>
          {props.sentence}
        </RowToggle>
      </div>
      {props.isWaiting && !props.fold.isOpen ? (
        <Note>
          {props.asker} <CardTime question={props.question} isPutOff={props.isPutOff} />
        </Note>
      ) : null}
    </div>
  );
}

function CardTime(props: Pick<CardLineProps, 'question' | 'isPutOff'>): ReactNode {
  const question = props.question;

  if (props.isPutOff && question.laterUntilMs !== null) {
    return (
      <>
        · Put off until <ShownTime atMs={question.laterUntilMs} />
      </>
    );
  }

  if (question.expiry !== null) {
    return (
      <>
        · expires <ShownTime atMs={question.expiry.atMs} />
      </>
    );
  }

  return (
    <>
      at <ShownTime atMs={question.raisedAtMs} />
    </>
  );
}
