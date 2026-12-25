import { match } from 'ts-pattern';
import { accountRefusal } from '../accounts/account-refusal.ts';
import { describeAccountRefusal } from '../accounts/describe-account-refusal.ts';
import { itemRefusal } from './change-refusal.ts';
import type { ChangeRefusal, ItemRefusal } from './change-refusal.ts';

// What the assistant hears when a change can't be made.
export function describeChangeRefusal(refusal: ChangeRefusal, ownerName: string): string {
  const item = itemRefusal.safeParse(refusal);

  return item.success
    ? describeItemRefusal(item.data, ownerName)
    : describeAccountRefusal(accountRefusal.parse(refusal), ownerName);
}

function describeItemRefusal(refusal: ItemRefusal, ownerName: string): string {
  return match(refusal.kind)
    .with(
      'not-organizer',
      () => 'Another account organizes this event, and only its organizer can change or cancel it.',
    )
    .with('cancelled', () => 'This event is cancelled.')
    .with('not-invited', () => 'This account is no guest of the event.')
    .with(
      'no-organizer',
      () => 'The event names no organizer that nixie can write to, so nobody would get the answer.',
    )
    .with(
      'unwritable-guest',
      () =>
        `Google would email a guest whose address nixie can't read, so nixie can't say whom this change reaches. Only ${ownerName} can make it, in Google Calendar.`,
    )
    .with(
      'nothing-to-change',
      () => 'It already stands as you asked, so there is nothing to change.',
    )
    .exhaustive();
}
