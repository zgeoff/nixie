import type { ShownConnection } from './types.ts';

interface AccountBadge {
  readonly tone: 'pink' | 'yellow';
  readonly text: string;
}

// What an account needs of the user, or null while it needs nothing.
export function pickAccountBadge(
  account: Pick<ShownConnection, 'state' | 'signIn' | 'catalogues'>,
  credential: string,
): AccountBadge | null {
  if (account.signIn?.state === 'waiting') {
    return { tone: 'pink', text: 'Waiting for sign-in' };
  }

  if (account.state === 'ended') {
    return { tone: 'pink', text: 'Sign-in ended' };
  }

  if (account.state === 'key-refused') {
    return { tone: 'pink', text: `${credential} refused` };
  }

  if (account.signIn?.state === 'failed') {
    return { tone: 'pink', text: 'Sign-in failed' };
  }

  if (account.state === 'not-connected') {
    return { tone: 'pink', text: 'Not connected' };
  }

  return account.catalogues.some((catalogue) => catalogue.isStale)
    ? { tone: 'yellow', text: 'Old model list' }
    : null;
}
