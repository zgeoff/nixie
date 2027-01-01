import type { ContractInputs, ContractOutputs } from '@heynixie/contract';
import { P, match } from 'ts-pattern';
import { describePasskeyRefusal } from '../../system/passkeys/describe-passkey-refusal.ts';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import type { NixieClient } from '../../system/types.ts';

export interface PasskeyAddInput {
  // The code from the host, or null to have a passkey you have allow the new one.
  readonly code: string | null;

  // null names the passkey after this browser.
  readonly label: string | null;
}

// needs-replace: nixie takes a passkey here only when it removes the others.
export type PasskeyAddEnd =
  | { readonly kind: 'added' }
  | { readonly kind: 'needs-replace' }
  | { readonly kind: 'not-added'; readonly sentence: string };

export type PressChoice = 'continue' | 'cancel';

type AllowedBy = ContractInputs['session']['beginPasskey']['by'];

// Adds a passkey that a code from the host allows, or a tap of one you have. The browser may want
// another press before it opens a sheet, which waitForPress asks for.
export async function writePasskeyAdd(
  nixie: NixieClient,
  input: PasskeyAddInput,
  waitForPress: () => Promise<PressChoice>,
): Promise<PasskeyAddEnd> {
  const session = nixie.client.session;

  const allowed: AllowedBy | PasskeyAddEnd =
    input.code === null
      ? await readTap(nixie, waitForPress)
      : { kind: 'host-code', code: input.code };

  if (allowed.kind !== 'host-code' && allowed.kind !== 'tap') {
    return allowed;
  }

  const begun = await session.beginPasskey({ by: allowed, endsOthers: false });

  if (begun.kind === 'refused') {
    return pickRefusedEnd(begun.why);
  }

  const made = await readPrompt(
    () => nixie.passkeys.prompts.makePasskey(begun.options),
    waitForPress,
  );

  if (made.kind !== 'answered') {
    const sentence =
      made.kind === 'failed'
        ? 'This browser could not make a passkey here. Try another browser or device.'
        : 'No passkey was added.';

    return { kind: 'not-added', sentence };
  }

  const added = await session.finishPasskey({
    clientActionID: crypto.randomUUID(),
    response: made.response,
    label: input.label,
  });

  return added.kind === 'refused' ? pickRefusedEnd(added.why) : { kind: 'added' };
}

async function readTap(
  nixie: NixieClient,
  waitForPress: () => Promise<PressChoice>,
): Promise<Extract<AllowedBy, { kind: 'tap' }> | PasskeyAddEnd> {
  const asked = await nixie.client.session.askTap({ purpose: { kind: 'add-passkey' } });

  if (asked.kind === 'no-passkey') {
    return { kind: 'needs-replace' };
  }

  if (asked.kind === 'invalid') {
    return {
      kind: 'not-added',
      sentence: 'nixie could not check the passkey. Reload the page and try again.',
    };
  }

  const tapped = await readPrompt(() => nixie.passkeys.prompts.tap(asked.options), waitForPress);

  return match(tapped)
    .with({ kind: 'answered' }, (answered) => ({
      kind: 'tap' as const,
      evidence: answered.response,
    }))
    .with({ kind: 'skipped' }, () => ({
      kind: 'not-added' as const,
      sentence: 'No passkey was added.',
    }))
    .with({ kind: 'cancelled' }, () => ({
      kind: 'not-added' as const,
      sentence: 'You closed the passkey sheet, so nothing changed.',
    }))
    .with({ kind: 'failed' }, () => ({
      kind: 'not-added' as const,
      sentence:
        'This browser could not use a passkey here. Try a code from nixie enrol-code on the host.',
    }))
    .exhaustive();
}

async function readPrompt(
  open: () => Promise<PromptEnd>,
  waitForPress: () => Promise<PressChoice>,
): Promise<Exclude<PromptEnd, { kind: 'needs-press' }> | { readonly kind: 'skipped' }> {
  const end = await open();

  if (end.kind !== 'needs-press') {
    return end;
  }

  if ((await waitForPress()) === 'cancel') {
    return { kind: 'skipped' };
  }

  return readPrompt(open, waitForPress);
}

type Refusal = Extract<ContractOutputs['session']['beginPasskey'], { kind: 'refused' }>['why'];

function pickRefusedEnd(why: Refusal): PasskeyAddEnd {
  return match(why)
    .with(P.union('other-address', 'too-many'), () => ({ kind: 'needs-replace' as const }))
    .otherwise((other) => ({
      kind: 'not-added' as const,
      sentence: describePasskeyRefusal(other),
    }));
}
