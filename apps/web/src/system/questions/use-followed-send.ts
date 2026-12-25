import type { OutputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { hasSend } from './has-send.ts';
import { isEndedRecord } from './is-ended-record.ts';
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
    enabled: (query) => options.isFollowing && !isEndedRecord(query.state.data?.records[0]),
  });

  const record = activity.data?.records[0];

  const read = useQuery({
    ...buildOperationQuery(nixie, 'kernel.result', input),
    enabled: options.isFollowing && (hasSend(options.first) || (record?.sends.length ?? 0) > 0),
  });

  // a result that nixie failed to read again may be from before the send ended, which the record tells
  const result = read.isError && canStillEnd(read.data?.result) ? undefined : read.data?.result;

  return options.isFollowing
    ? pickFollowedResult({ first: options.first, result, record })
    : options.first;
}

// Whether the send can still end otherwise: it is under way, or nobody knows yet whether it went.
function canStillEnd(result: OutputOf<'kernel.result'>['result'] | undefined): boolean {
  return (
    result?.kind === 'sending' || (result?.kind === 'sent' && result.outcome.kind === 'unknown')
  );
}
