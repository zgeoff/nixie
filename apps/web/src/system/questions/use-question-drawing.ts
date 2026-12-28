import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { isTapWait } from './is-tap-wait.ts';
import type { Question } from './types.ts';

type Drawing = Extract<Question['description'], { readonly kind: 'drawn' }>['value'];

export interface QuestionDrawing {
  // Null when the question has no readable description.
  readonly value: Drawing | null;
  readonly isLoading: boolean;
}

// What a card shows of its action. The question of an action that waits for your passkey says only why
// it stopped, so its card reads what the action does.
export function useQuestionDrawing(
  question: Question,
  isActionForgotten: boolean,
): QuestionDrawing {
  const nixie = useNixieClient();
  const isWaiting = !isActionForgotten && isTapWait(question);
  const asked = question.description.kind === 'drawn' ? question.description.value : null;

  const activity = useQuery({
    ...buildOperationQuery(nixie, 'kernel.activity', { actionID: question.actionID }),
    enabled: isWaiting,
  });

  if (!isWaiting || asked === null) {
    return { value: asked, isLoading: false };
  }

  const summary = activity.data?.records[0]?.summary ?? asked;

  return {
    value: { ...summary, approveLabel: 'Tap and resume' },
    isLoading: activity.isLoading,
  };
}
