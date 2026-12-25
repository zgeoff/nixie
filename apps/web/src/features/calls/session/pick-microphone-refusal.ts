import { match } from 'ts-pattern';

// Why the browser gave no microphone, and what you can do about it. A browser gives the same error for a
// block and for a closed prompt.
export function pickMicrophoneRefusal(error: unknown): string {
  const name = error instanceof DOMException || error instanceof Error ? error.name : '';

  return match(name)
    .with(
      'NotAllowedError',
      'SecurityError',
      () =>
        'nixie cannot use the microphone. Allow it for this site in the browser settings, then try again.',
    )
    .with(
      'NotFoundError',
      'OverconstrainedError',
      () => 'This device has no microphone. Plug one in and try again.',
    )
    .otherwise(() => 'The microphone did not open. Try again.');
}
