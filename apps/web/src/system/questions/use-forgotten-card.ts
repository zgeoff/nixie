import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import type { Question } from './types.ts';
import { useForgottenAction } from './use-forgotten-action.ts';

export interface ForgottenCard {
  // Whether the action was forgotten. The question keeps its own description.
  readonly isForgotten: boolean;

  // The stored question, including the description it kept when it closed.
  readonly kept: Question;
}

// An ended card leaves the open list. Read its question separately from its action result.
export function useForgottenCard(question: Question, isEnded: boolean): ForgottenCard {
  const nixie = useNixieClient();
  const isActionForgotten = useForgottenAction(question.actionID, isEnded);

  const read = useQuery({
    ...buildOperationQuery(nixie, 'kernel.questions', { questionID: question.id }),
    enabled: isEnded,
  });

  const current = isEnded
    ? read.data?.find((candidate) => candidate.id === question.id)
    : undefined;

  return { isForgotten: isActionForgotten, kept: current ?? question };
}
