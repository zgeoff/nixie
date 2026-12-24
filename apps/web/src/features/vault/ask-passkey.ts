import type { AnsweredPrompt, TapOptions } from '../../system/passkeys/types.ts';
import type { NixieClient } from '../../system/types.ts';
import { LockStepError } from './lock-step-error.ts';
import type { WaitForPress } from './types.ts';

// Opens the passkey sheet, after another press when the browser wants one.
export async function askPasskey(
  nixie: NixieClient,
  options: TapOptions,
  waitForPress: WaitForPress,
): Promise<AnsweredPrompt> {
  let prompted = await nixie.passkeys.prompts.tap(options);

  while (prompted.kind === 'needs-press') {
    await waitForPress();

    prompted = await nixie.passkeys.prompts.tap(options);
  }

  if (prompted.kind === 'answered') {
    return prompted;
  }

  const sentence =
    prompted.kind === 'cancelled'
      ? 'You closed the passkey sheet, so nothing changed.'
      : 'This browser could not use a passkey here, so nothing changed.';

  throw new LockStepError(sentence);
}
