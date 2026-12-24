import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { NoAnswerError } from '../act/no-answer-error.ts';
import { PressWait } from '../act/press-wait.tsx';
import { runForValue } from '../act/run-for-value.ts';
import { usePress } from '../act/use-press.ts';
import { describeCallError } from '../errors/describe-call-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { buildAnswerInput } from './build-answer-input.ts';
import { formatAnswer } from './format-answer.ts';
import { isDoneOutcome } from './is-done-outcome.ts';
import type { PageAnswer } from './pick-question-cards.ts';
import type { AnswerResult, Question } from './types.ts';

const wide = css({ flexBasis: 'full', fontSize: 'sm' });

export interface ApproveRoutineProps {
  // the routine questions that wait, as their cards show them
  readonly questions: readonly Question[];
  readonly selectedIDs: ReadonlySet<string>;
  readonly isDisabled: boolean;

  // told which questions the press answers as it starts, and none once it ends
  readonly onAnswering: (questions: readonly Question[]) => void;
  readonly onSettled: (question: Question, answer: PageAnswer) => void;
}

// An answer that ran nothing, with why.
interface IdleAnswer {
  readonly questionID: string;
  readonly text: string;
}

// Approves each routine question, or each one you ticked, with an answer of its own, in the order of the
// page, so one that changed or failed holds no other back. It lists each answer that changed nothing,
// because the card of one is folded.
export function ApproveRoutine(props: ApproveRoutineProps): ReactNode {
  const press = usePress('kernel.answer', null);
  const queryClient = useQueryClient();
  const [idle, setIdle] = useState<readonly IdleAnswer[]>([]);
  const selected = props.questions.filter((question) => props.selectedIDs.has(question.id));

  const markIdle = (question: Question, reason: string): void => {
    const text = `${readSentence(question)}: ${reason}`;

    setIdle((current) => [...current, { questionID: question.id, text }]);
  };

  const approve = useMutation({
    onMutate: (questions: readonly Question[]) => {
      setIdle([]);

      props.onAnswering(questions);
    },
    mutationFn: async (questions: readonly Question[]) => {
      for (const question of questions) {
        try {
          const input = buildAnswerInput(question, { choice: 'approve' }, [], '');

          const answer = await runForValue(press, input);

          if (!hasCounted(answer)) {
            markIdle(question, formatAnswer(answer, 'approve'));
          }

          props.onSettled(question, { kind: 'answered', answer, choice: 'approve' });
        } catch (error) {
          markIdle(question, describeCallError(error));

          props.onSettled(question, { kind: 'failed' });

          // nixie can't be reached, so the rest would each wait a minute for the same end
          if (error instanceof NoAnswerError) {
            throw error;
          }
        }
      }
    },
    onSettled: () => {
      props.onAnswering([]);
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('kernel.questions') });
    },
  });

  return (
    <>
      {props.questions.length > 1 || approve.isPending ? (
        <div className={pageStyles.actions}>
          <button
            className={pageStyles.button}
            disabled={props.isDisabled || approve.isPending || selected.length === 0}
            onClick={() => {
              approve.mutate(selected);
            }}
            type="button"
          >
            Approve selected
          </button>
          <button
            className={pageStyles.button}
            disabled={props.isDisabled || approve.isPending}
            onClick={() => {
              approve.mutate(props.questions);
            }}
            type="button"
          >
            Approve all {props.questions.length} routine
          </button>
        </div>
      ) : null}
      <PressWait press={press} />
      {approve.isError ? (
        <p className={wide} role="alert">
          nixie did not answer, so some of these may still wait. Check each card before you approve
          it again.
        </p>
      ) : null}
      {idle.length === 0 ? null : (
        <ul aria-label="Answers that changed nothing" className={wide} role="status">
          {idle.map((line) => (
            <li key={line.questionID}>{line.text}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function readSentence(question: Question): string {
  return question.description.kind === 'drawn'
    ? question.description.value.sentence
    : question.operation;
}

// Whether the approval did something: it ran the action, sent it, or nixie holds it to run later.
function hasCounted(answer: AnswerResult): boolean {
  return (
    answer.kind === 'held' ||
    (answer.kind === 'answered' &&
      (answer.result.kind === 'sending' ||
        answer.result.kind === 'sent' ||
        isDoneOutcome({ kind: 'answered', answer, choice: 'approve' })))
  );
}
