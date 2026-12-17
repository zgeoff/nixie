import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildActQuery } from '../act/build-act-query.ts';
import { describeCallError } from '../errors/describe-call-error.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import type { PageAnswer, TrackedQuestion } from './pick-question-cards.ts';
import { pickQuestionCards } from './pick-question-cards.ts';
import { QuestionCard } from './question-card.tsx';
import type { Question } from './types.ts';

const page = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  marginInline: 'auto',
  maxWidth: '3xl',
  padding: '4',
});

const heading = css({ fontSize: 'xl', fontWeight: 'bold' });
const muted = css({ color: 'textMuted' });

export function QuestionsPage(): ReactNode {
  const nixie = useNixieClient();
  const questions = useQuery(buildActQuery(nixie, 'kernel.questions', { state: 'open' }));

  // A question this page answered keeps its card, with how it ended, until the owner leaves.
  const [tracked, setTracked] = useState<readonly TrackedQuestion[]>([]);
  const cards = pickQuestionCards(questions.data ?? [], tracked);

  const onSettled = (question: Question, answer: PageAnswer): void => {
    setTracked((current) => [...current, { question, answer }]);
  };

  return (
    <main className={page}>
      <h1 className={heading}>Approvals</h1>
      {questions.isPending ? <p className={muted}>Loading what waits for you…</p> : null}
      {questions.isError ? (
        <p role="alert">
          What waits for you did not load. {describeCallError(questions.error)}{' '}
          <button
            onClick={() => {
              void questions.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {questions.isSuccess && cards.length === 0 ? (
        <p className={muted}>Nothing waits for your approval.</p>
      ) : null}
      {cards.map((card) => (
        <QuestionCard
          key={card.question.id}
          onSettled={onSettled}
          outcome={card.outcome}
          question={card.question}
        />
      ))}
    </main>
  );
}
