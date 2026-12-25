import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import type { Question } from './types.ts';
import { useForgottenAction } from './use-forgotten-action.ts';

export interface ForgottenCard {
  // whether the page has read that the words this card drew are gone
  readonly isForgotten: boolean;

  // the question as nixie still keeps it: as the card drew it, until a forget erased its words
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

  const erased = read.data?.find(
    (candidate) => candidate.id === question.id && candidate.description.kind === 'failed',
  );

  return isEnded && question.description.kind === 'drawn' && erased !== undefined
    ? { isForgotten: true, kept: erased }
    : { isForgotten: isActionForgotten, kept: question };
}
