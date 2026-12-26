import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import type { Question } from './types.ts';
import { useForgottenAction } from './use-forgotten-action.ts';

export interface ForgottenCard {
  // whether the page has read that the words this card drew are gone
  readonly isForgotten: boolean;

  // the question as nixie still keeps it, which a forget can take words from
  readonly kept: Question;
}

// Whether a forget erased what a card says. The page keeps an ended card as it drew it, and the list
// no longer holds its question, so an ended card reads its own question again.
export function useForgottenCard(question: Question, isEnded: boolean): ForgottenCard {
  const nixie = useNixieClient();
  const isActionForgotten = useForgottenAction(question.actionID);

  const read = useQuery({
    ...buildOperationQuery(nixie, 'kernel.questions', { questionID: question.id }),
    enabled: isEnded,
  });

  const current = isEnded
    ? read.data?.find((candidate) => candidate.id === question.id)
    : undefined;

  const isErased = question.description.kind === 'drawn' && current?.description.kind === 'failed';

  return { isForgotten: isActionForgotten || isErased, kept: current ?? question };
}
