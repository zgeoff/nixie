import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import type { AnsweredResult, Question } from './types.ts';
import { useFollowedSend } from './use-followed-send.ts';

export interface ClosedSendOptions {
  readonly isForgotten: boolean;
  readonly actionID: string;
  readonly questionID: string;
}

export interface ClosedSend {
  // how the question stands, or undefined until it loads
  readonly state: Question['state'] | undefined;

  // how the send that the answer approved stands, or null when it approved none
  readonly followed: AnsweredResult | null;
}

// How a question stands that this page holds no reply about, and what became of its send.
export function useClosedSend(options: ClosedSendOptions): ClosedSend {
  const nixie = useNixieClient();

  const read = useQuery(
    buildOperationQuery(nixie, 'kernel.questions', { questionID: options.questionID }),
  );

  const state = read.data?.[0]?.state;

  const followed = useFollowedSend({
    actionID: options.actionID,
    first: null,
    isForgotten: options.isForgotten,
    isFollowing: state?.kind === 'answered' && state.choice === 'approve',
  });

  return { state, followed };
}
