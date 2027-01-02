import type { ContractOutputs } from '@heynixie/contract';
import { P, match } from 'ts-pattern';
import type { NixieClient } from '../types.ts';
import { describePasskeyRefusal } from './describe-passkey-refusal.ts';
import type {
  AddWithPasskeyEnd,
  AnsweredPrompt,
  AskedTap,
  KeyCopier,
  PressChoice,
  PromptEnd,
} from './types.ts';

export interface PasskeyAdd {
  // null names the passkey after this browser
  readonly label: string | null;
  readonly waitForPress: () => Promise<PressChoice>;

  // opens what gives the new passkey a copy of a key that the one you have holds, or null for no copy
  readonly openKeyCopier?: (
    nixie: NixieClient,
    asked: AskedTap,
    answered: AnsweredPrompt,
  ) => Promise<KeyCopier | null>;
}

// Adds a passkey that a tap of one you have allows. The browser may want another press before it opens
// a sheet, which waitForPress asks for.
export async function writePasskeyAdd(
  nixie: NixieClient,
  add: PasskeyAdd,
): Promise<AddWithPasskeyEnd> {
  const waitForPress = add.waitForPress;

  const tapped = await readTap(nixie, waitForPress);

  if (tapped.kind !== 'tapped') {
    return tapped;
  }

  const openKeyCopier = add.openKeyCopier;

  const copier =
    openKeyCopier === undefined ? null : await openKeyCopier(nixie, tapped.asked, tapped.answered);

  try {
    return await writeAllowedPasskey(
      nixie,
      { label: add.label, allowedBy: tapped.answered, copier },
      waitForPress,
    );
  } finally {
    copier?.close();
  }
}

interface AnsweredTap {
  readonly kind: 'tapped';
  readonly asked: AskedTap;
  readonly answered: AnsweredPrompt;
}

async function readTap(
  nixie: NixieClient,
  waitForPress: () => Promise<PressChoice>,
): Promise<AnsweredTap | AddWithPasskeyEnd> {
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
      kind: 'tapped' as const,
      asked,
      answered,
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

interface AllowedAdd {
  readonly label: string | null;
  readonly allowedBy: AnsweredPrompt;
  readonly copier: KeyCopier | null;
}

async function writeAllowedPasskey(
  nixie: NixieClient,
  add: AllowedAdd,
  waitForPress: () => Promise<PressChoice>,
): Promise<AddWithPasskeyEnd> {
  const session = nixie.client.session;

  const begun = await session.beginPasskey({
    by: { kind: 'tap', evidence: add.allowedBy.response },
    endsOthers: false,
  });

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

  const keyCopy = add.copier === null ? null : await add.copier.createCopy(made);

  const added = await session.finishPasskey({
    clientActionID: crypto.randomUUID(),
    response: made.response,
    label: add.label,
    ...(keyCopy === null ? {} : { keyCopy }),
  });

  return added.kind === 'refused'
    ? pickRefusedEnd(added.why)
    : { kind: 'added', passkeyID: added.passkeyID };
}

type Refusal = Extract<ContractOutputs['session']['beginPasskey'], { kind: 'refused' }>['why'];

function pickRefusedEnd(why: Refusal): AddWithPasskeyEnd {
  return match(why)
    .with(P.union('other-address', 'too-many'), () => ({ kind: 'needs-replace' as const }))
    .otherwise((other) => ({
      kind: 'not-added' as const,
      sentence: describePasskeyRefusal(other),
    }));
}
