import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { pickFollowedResult } from './pick-followed-result.ts';
import type { AnsweredResult } from './types.ts';

export interface FollowedSendOptions {
  readonly actionID: string;

  // what the answer to the card said, or null when this page has no answer of its own
  readonly first: AnsweredResult | null;

  // whether the answer may have begun a send. A card that can't have one reads nothing.
  readonly isFollowing: boolean;
}

// How an approved action's send stands now, read again on live events, or null for an action that sent
// nothing. It goes on after the send ends, so a forget takes the reason off the card too.
export function useFollowedSend(options: FollowedSendOptions): AnsweredResult | null {
  const nixie = useNixieClient();
  const input = { actionID: options.actionID };

  const activity = useQuery({
    ...buildOperationQuery(nixie, 'kernel.activity', input),
    enabled: options.isFollowing,
  });

  const record = activity.data?.records[0];
  const hasSend = options.first?.kind === 'sending' || (record?.sends.length ?? 0) > 0;

  const read = useQuery({
    ...buildOperationQuery(nixie, 'kernel.result', input),
    enabled: options.isFollowing && hasSend,
  });

  return options.isFollowing
    ? pickFollowedResult({ first: options.first, result: read.data?.result, record })
    : options.first;
}
