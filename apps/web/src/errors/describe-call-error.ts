import { ORPCError } from '@orpc/client';
import { match } from 'ts-pattern';

// A refusal in the owner's words, from the API's typed answer and never from a model. Each one says
// what the owner can do next.
export function describeCallError(error: unknown): string {
  if (!(error instanceof ORPCError)) {
    return 'nixie could not be reached. Check the connection, then try again.';
  }

  const data: unknown = error.data;

  return match(String(error.code))
    .with(
      'HELD',
      () => `It waits for your approval: ${readField(data, 'reason')}. Answer it in Approvals.`,
    )
    .with('DENIED', () => `A rule refuses this: ${readField(data, 'reason')}.`)
    .with('INVALID', () => `nixie refused it: ${readField(data, 'issue')}.`)
    .with('STOPPED', () => 'nixie is stopping or has not started. Try again in a moment.')
    .with(
      'UNAUTHORIZED',
      () => 'Your session ended. Enrol this browser again with a code from nixie enrol-code.',
    )
    .with(
      'ENROLMENT_CODE_INVALID',
      () => 'That code is unknown, used or lapsed. Run nixie enrol-code on the host for a new one.',
    )
    .with(
      'CARD_STALE',
      () =>
        'This call changed after you opened it, so nothing ran. Check the new card, then answer.',
    )
    .with(
      'STALE_VERSION',
      () => 'It changed after you opened it, so nothing changed. Check it, then try again.',
    )
    .with('WRONG_STATE', () => 'It moved to another state after you opened it, so nothing changed.')
    .with(
      'PINNED_CORE_FULL',
      () => 'The pinned core has no room for this item. Unpin another item first.',
    )
    .with('UNTIL_PASSED', () => `Its end time has passed: ${readField(data, 'reason')}.`)
    .with('NOT_ACTIVE', () => 'The reminder was already delivered, so nothing changed.')
    .with('NOT_FOUND', () => 'nixie has no record of it. It may be gone already.')
    .with('FILE_NOT_FOUND', () => 'The file is forgotten or was never sent.')
    .with('FILE_DAMAGED', () => `The file would not open: ${readField(data, 'reason')}.`)
    .with('UNAVAILABLE', () => 'This nixie runs no feature for this, so nothing changed.')
    .with('CLOSED', () => `It was already answered: ${readVerdict(data)}.`)
    .with(
      'CLIENT_ACTION_ID_REUSED',
      () => 'nixie holds other words under this send. Write the message again.',
    )
    .otherwise(() => 'nixie failed to answer. Try again.');
}

function readField(data: unknown, key: string): string {
  const value: unknown =
    typeof data === 'object' && data !== null ? Reflect.get(data, key) : undefined;

  return typeof value === 'string' && value !== '' ? value : 'no reason given';
}

function readVerdict(data: unknown): string {
  return readField(data, 'verdict') === 'approve' ? 'approved' : 'rejected';
}
