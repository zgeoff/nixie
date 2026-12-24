import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { NoAnswerError } from '../act/no-answer-error.ts';
import { PressWait } from '../act/press-wait.tsx';
import { runForValue } from '../act/run-for-value.ts';
import { usePress } from '../act/use-press.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { buildAnswerInput } from './build-answer-input.ts';
import type { PageAnswer } from './pick-question-cards.ts';
import type { Question } from './types.ts';

const alert = css({ flexBasis: 'full' });

export interface ApproveRoutineProps {
  // the routine questions that wait, as their cards show them
  readonly questions: readonly Question[];
  readonly isDisabled: boolean;

  // told which questions the press answers as it starts, and none once it ends
  readonly onAnswering: (questions: readonly Question[]) => void;
  readonly onSettled: (question: Question, answer: PageAnswer) => void;
}

// Approves each routine question with an answer of its own, in the order of the page, so one that
// changed or failed holds no other back. Each card says how its own answer ended.
export function ApproveRoutine(props: ApproveRoutineProps): ReactNode {
  const press = usePress('kernel.answer', null);
  const queryClient = useQueryClient();

  const approve = useMutation({
    onMutate: props.onAnswering,
    mutationFn: async (questions: readonly Question[]) => {
      for (const question of questions) {
        try {
          const input = buildAnswerInput(question, { choice: 'approve' }, [], '');

          const answer = await runForValue(press, input);

          props.onSettled(question, { kind: 'answered', answer, choice: 'approve' });
        } catch (error) {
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
      <PressWait press={press} />
      {approve.isError ? (
        <p className={alert} role="alert">
          nixie did not answer, so some of these may still wait. Check each card before you approve
          it again.
        </p>
      ) : null}
    </>
  );
}
