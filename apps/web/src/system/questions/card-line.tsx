import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { ApprovalBar } from '../design/approval-bar/approval-bar.tsx';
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

const summary = css({
  color: 'text.muted',
  textStyle: 'note',
  marginTop: '-3',
  marginInlineStart: '3',
  paddingBottom: '1',
  '&[data-selectable]': { marginInlineStart: '9' },
});

export function CardLine(props: CardLineProps): ReactNode {
  return (
    <>
      <ApprovalBar {...props.fold} title={props.sentence} />
      {props.isWaiting && !props.fold.isOpen ? (
        <p className={summary} data-selectable={props.fold.selection !== undefined || undefined}>
          {props.asker} <CardTime question={props.question} isPutOff={props.isPutOff} />
        </p>
      ) : null}
    </>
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
