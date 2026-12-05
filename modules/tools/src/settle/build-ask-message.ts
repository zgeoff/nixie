import invariant from 'tiny-invariant';
import { buildMessage } from './build-message';
import type { Settled } from './types';

export function buildAskMessage(shortID: string | null, cause: string | null = null): Settled {
  invariant(shortID !== null && shortID !== '', 'an ask wrote an action proposal');

  const waiting = `Waiting for approval as \`${shortID}\`. You can keep working; you will hear the answer in your inbox.`;
  const text = cause === null ? waiting : `${waiting} ${cause}`;

  return buildMessage('queued', text, { isError: false });
}
