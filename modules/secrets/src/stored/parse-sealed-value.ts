import { UnreadableEventError } from '@heynixie/kernel';
import type { PayloadOpened } from '@heynixie/kernel';
import { parseSecretPayload } from './parse-secret-payload.ts';

// The value a present payload seals. One that is damaged or can't be read throws, so nothing is sent.
export function parseSealedValue(
  eventKind: string,
  opened: Exclude<PayloadOpened, { readonly kind: 'erased' }>,
): string {
  if (opened.kind === 'damaged') {
    throw new Error(`the stored secret is damaged: ${opened.detail}`);
  }

  const value = parseSecretPayload(eventKind, opened.payload).value;

  if (value === null) {
    throw new UnreadableEventError(eventKind, 'value');
  }

  return value;
}
