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
    .with('UNAUTHORIZED', () => 'nixie refused the token. Sign in again.')
    .with('NOT_FOUND', () => 'nixie has no record of it. It may be gone already.')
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
