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
      'other-calendar',
      () =>
        "The event is on a calendar that isn't this account's own, so the answer would go as somebody else. When the account is a guest too, find the event with calendar_list_events and no calendarID, then answer it there.",
    )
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
      () => 'The call names nothing to change. Give at least one field or guest to change.',
    )
    .with(
      'shared-file',
      () =>
        'The file is shared, or sits in a shared drive, and a change would reach everyone who can read it. When that is no longer so, read the file again with drive_read, then ask again.',
    )
    .with(
      'trashed-file',
      () =>
        'The file is in the trash. When it is out again, read it with drive_read, then ask again.',
    )
    .with('unwritable-file', () => 'Only a Google Doc and a text file take new content.')
    .with(
      'untrashable-file',
      () =>
        'nixie moves only a private file of this account in My Drive to the trash, and no folder. Google also has to let the account move it.',
    )
    .exhaustive();
}
