import type { EventEnvelope } from '@heynixie/kernel';
import { SIGN_IN_KINDS } from '../sign-in/sign-in-kinds.ts';
import { SECRETS_SERVICE } from './attach-use.ts';
import { SITES_KINDS } from './sites-projection.ts';

// The service's own events that never hold a value. Any other kind of its own counts as one that may.
const HARMLESS_KINDS: ReadonlySet<string> = new Set([
  SITES_KINDS.removed,
  SITES_KINDS.signedIn,
  SIGN_IN_KINDS.sent,
  SIGN_IN_KINDS.ended,
  SIGN_IN_KINDS.troubleChanged,
  `${SECRETS_SERVICE}.secret-renewal`,
]);

// Whether an event's payload holds a secret, for whoever shows or copies the log's payloads. True
// when this package can't tell: for a kind of the service's own that this list doesn't name, and for
// any event whose clear part says it is a version of a secret.
export function canHoldSecret(event: Pick<EventEnvelope, 'clear' | 'kind'>): boolean {
  const isOwn = event.kind.startsWith(`${SECRETS_SERVICE}.`);

  return (isOwn && !HARMLESS_KINDS.has(event.kind)) || Object.hasOwn(event.clear, 'secret');
}
