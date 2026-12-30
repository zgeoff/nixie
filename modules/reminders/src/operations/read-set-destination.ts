import type { WiredRead } from '@heynixie/kernel';
import type { ReminderAddressing, ReminderDestination, SetReminderInput } from '../types.ts';

type SetDestination =
  | { readonly kind: 'found'; readonly destination: ReminderDestination }
  | {
      readonly kind: 'unavailable';
      readonly reason: string;
    };

export async function readSetDestination(
  wired: WiredRead,
  addressing: ReminderAddressing,
  input: SetReminderInput,
): Promise<SetDestination> {
  if (input.threadID === undefined) {
    return {
      kind: 'unavailable',
      reason: 'Pass the ID of an existing thread from threads_list.',
    };
  }

  const reason = await addressing.readThreadUnavailable(wired, input.threadID);

  return reason === null
    ? { kind: 'found', destination: { threadID: input.threadID } }
    : { kind: 'unavailable', reason };
}
