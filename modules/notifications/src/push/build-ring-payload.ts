import invariant from 'tiny-invariant';
import type { PushPayload } from '../types.ts';

// Refuses a link that resolves to another site, because a tap opens it.
export function buildRingPayload(link: string, origin: string): PushPayload {
  const url = new URL(link, origin);

  invariant(url.origin === new URL(origin).origin, 'a ring links a page of nixie');

  return { text: 'nixie is calling', link: url.href, isLoud: true };
}
