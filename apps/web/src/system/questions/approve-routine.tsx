import { ErrorNote, Pressable, SelectionBar } from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { NoAnswerError } from '../act/no-answer-error.ts';
import { PressWait } from '../act/press-wait.tsx';
import { runForValue } from '../act/run-for-value.ts';
import { usePress } from '../act/use-press.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { buildAnswerInput } from './build-answer-input.ts';
import { formatAnswer } from './format-answer.ts';
import { isDoneOutcome } from './is-done-outcome.ts';
import { openApprovedSignIn } from './open-approved-sign-in.ts';
import type { PageAnswer } from './pick-question-cards.ts';
import type { AnswerResult, Question } from './types.ts';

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
  readonly selected: readonly Question[];
  readonly onSelectAll: (questions: readonly Question[]) => void;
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
  const selected = props.selected;
  const allSelected = selected.length > 0 && selected.length === props.questions.length;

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
        <SelectionBar
          busy={approve.isPending}
          clearLabel="Clear selection"
          onClear={
            selected.length === 0
              ? undefined
              : () => {
                  props.onSelectAll([]);
                }
          }
          title={selected.length === 0 ? 'None selected' : `${selected.length} selected`}
        >
          <Pressable
            disabled={
              props.isDisabled || approve.isPending || allSelected || props.questions.length < 2
            }
            kind="plain"
            label={`Select all ${props.questions.length}`}
            onClick={() => {
              props.onSelectAll(props.questions);
            }}
            size="small"
          />
          <Pressable
            disabled={props.isDisabled || approve.isPending || selected.length === 0}
            kind="sky"
            label="Approve selected"
            onClick={() => {
              approve.mutate(selected);
            }}
            size="small"
          />
        </SelectionBar>
      ) : null}
      <PressWait press={press} />
      {approve.isError ? (
        <ErrorNote>
          nixie did not answer, so some of these may still wait. Check each action before you
          approve it again.
        </ErrorNote>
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
