import { FactList } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import type { Question } from './types.ts';

export interface CardCausesProps {
  // each step by its name, from where it began
  readonly question: Question;
  readonly original: { readonly label: string; readonly value: string } | undefined;
  readonly causes: readonly string[];
}

export function CardCauses(props: CardCausesProps): ReactNode {
  const question = props.question;
  const original = props.original;

  return (
    <FactList
      facts={[
        { label: 'Operation', value: <code>{question.operation}</code> },
        { label: 'Request', value: <code>{question.shortID}</code> },
        { label: 'Action', value: <code>{question.actionID}</code> },
        { label: 'Actor', value: <code>{question.actorID}</code> },
        ...(original === undefined
          ? []
          : [{ label: `${original.label} (as recorded)`, value: original.value }]),
        ...(props.causes.length === 0
          ? []
          : [{ label: 'Source records', value: <SourceRecords {...props} /> }]),
      ]}
    />
  );
}

const records = css({
  listStyleType: 'decimal',
  paddingInlineStart: '5',
  '& li + li': { marginTop: '1' },
});

function SourceRecords(props: CardCausesProps): ReactNode {
  return (
    <ol aria-label="Source records" className={records}>
      {props.causes.map((cause, index) => {
        const source = props.question.cause[index];
        const identity = source === undefined ? null : `${source.type} ${source.id}`;

        return (
          <li key={index}>
            {cause}
            {identity === null || identity === cause ? null : (
              <code className={css({ color: 'text.muted', display: 'block' })}>{identity}</code>
            )}
          </li>
        );
      })}
    </ol>
  );
}
