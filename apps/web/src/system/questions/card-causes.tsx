import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import type { Question } from './types.ts';

export interface CardCausesProps {
  // each step by its name, from where it began
  readonly question: Question;
  readonly original: { readonly label: string; readonly value: string } | undefined;
  readonly causes: readonly string[];
}

const details = css({
  color: 'text.muted',
  textStyle: 'note',
  minWidth: '0',
  display: 'grid',
  gap: '2',
  '& dt': { textStyle: 'noteStrong' },
  '& dd': { color: 'text', minWidth: '0', overflowWrap: 'anywhere' },
  '& code': { fontSize: '0.9em' },
  '& ol': { listStyleType: 'decimal', paddingInlineStart: '5' },
  '& li + li': { marginTop: '1' },
});

export function CardCauses(props: CardCausesProps): ReactNode {
  const question = props.question;

  return (
    <dl className={details}>
      <div>
        <dt>Operation</dt>
        <dd>
          <code>{question.operation}</code>
        </dd>
      </div>
      <div>
        <dt>Request</dt>
        <dd>
          <code>{question.shortID}</code>
        </dd>
      </div>
      <div>
        <dt>Action</dt>
        <dd>
          <code>{question.actionID}</code>
        </dd>
      </div>
      <div>
        <dt>Actor</dt>
        <dd>
          <code>{question.actorID}</code>
        </dd>
      </div>
      {props.original === undefined ? null : (
        <div>
          <dt>{props.original.label} (as recorded)</dt>
          <dd>{props.original.value}</dd>
        </div>
      )}
      {props.causes.length === 0 ? null : (
        <div>
          <dt>Source records</dt>
          <dd>
            <ol aria-label="Source records">
              {props.causes.map((cause, index) => {
                const original = question.cause[index];
                const identity = original === undefined ? null : `${original.type} ${original.id}`;

                return (
                  <li key={index}>
                    {cause}
                    {identity === null || identity === cause ? null : (
                      <code className={css({ display: 'block', color: 'text.muted' })}>
                        {identity}
                      </code>
                    )}
                  </li>
                );
              })}
            </ol>
          </dd>
        </div>
      )}
    </dl>
  );
}
