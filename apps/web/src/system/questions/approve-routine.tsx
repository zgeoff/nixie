import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { NoAnswerError } from '../act/no-answer-error.ts';
import { PressWait } from '../act/press-wait.tsx';
import { runForValue } from '../act/run-for-value.ts';
import { usePress } from '../act/use-press.ts';
import { Pressable } from '../design/pressable/pressable.tsx';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { buildAnswerInput } from './build-answer-input.ts';
import { formatAnswer } from './format-answer.ts';
import { isDoneOutcome } from './is-done-outcome.ts';
import { openApprovedSignIn } from './open-approved-sign-in.ts';
import type { PageAnswer } from './pick-question-cards.ts';
import type { AnswerResult, Question } from './types.ts';

const wide = css({ flexBasis: 'full', fontSize: 'sm' });

// An answer that ran nothing, with why.
export interface IdleAnswer {
  readonly questionID: string;
  readonly text: string;
}

export interface ApproveRoutineProps {
  // the routine questions that wait, as their cards show them
  readonly questions: readonly Question[];

  // Keep the toolbar in place when you start editing or answering one of the waiting cards.
  readonly waitingCount: number;
  readonly selectedIDs: ReadonlySet<string>;
  readonly isDisabled: boolean;

  // told which questions the press answers as it starts, and none once it ends
  readonly onAnswering: (questions: readonly Question[]) => void;
  readonly onSettled: (question: Question, answer: PageAnswer) => void;

  // told each answer that ran nothing, for the page to list below the cards, where it moves none
  readonly onIdle: (idle: IdleAnswer) => void;
}

// Approves each routine question, or each one you ticked, with an answer of its own, in the order of the
// page, so one that changed or failed holds no other back.
export function ApproveRoutine(props: ApproveRoutineProps): ReactNode {
  const press = usePress('kernel.answer', null);
  const queryClient = useQueryClient();
  const modules = useWebModules();
  const selected = props.questions.filter((question) => props.selectedIDs.has(question.id));

  const markIdle = (question: Question, reason: string): void => {
    props.onIdle({ questionID: question.id, text: `${readSentence(question)}: ${reason}` });
  };

  const approve = useMutation({
    onMutate: (questions: readonly Question[]) => {
      props.onAnswering(questions);
    },
    mutationFn: async (questions: readonly Question[]) => {
      for (const question of questions) {
        try {
          const input = buildAnswerInput(question, { choice: 'approve' }, [], '');

          const result = await runForValue(press, input);

          const answer = openApprovedSignIn(modules, question, result);

          if (!hasCounted(answer)) {
            markIdle(question, formatAnswer(answer, 'approve'));
          }

          props.onSettled(question, { kind: 'answered', answer, choice: 'approve' });
        } catch (error) {
          markIdle(question, describeRequestError(error));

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
      {props.waitingCount > 1 || selected.length > 0 || approve.isPending ? (
        <div className={css({ display: 'grid', minWidth: '0', gap: '2' })}>
          <p className={pageStyles.muted} aria-live="polite">
            {selected.length} selected
          </p>
          <div
            className={css({
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 12rem), 1fr))',
              maxWidth: '27rem',
              minWidth: '0',
              gap: '2',
            })}
          >
            <Pressable
              kind="sky"
              size="small"
              label="Approve selected"
              disabled={props.isDisabled || approve.isPending || selected.length === 0}
              onClick={() => {
                approve.mutate(selected);
              }}
            />
            {props.waitingCount > 1 || approve.isPending ? (
              <Pressable
                kind="plain"
                size="small"
                label={
                  props.questions.length > 1
                    ? `Approve all ${String(props.questions.length)} routine`
                    : 'Approve all routine'
                }
                disabled={props.isDisabled || approve.isPending || props.questions.length < 2}
                onClick={() => {
                  approve.mutate(props.questions);
                }}
              />
            ) : null}
          </div>
        </div>
      ) : null}
      <PressWait press={press} />
      {approve.isError ? (
        <p className={wide} role="alert">
          nixie did not answer, so some of these may still wait. Check each action before you
          approve it again.
        </p>
      ) : null}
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
