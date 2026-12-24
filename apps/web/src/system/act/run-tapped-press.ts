import type { ContractOutputs, InputOf, OperationName } from '@heynixie/contract';
import { openTapKey } from '../locked-secrets/open-tap-key.ts';
import { pickTapOptions } from '../locked-secrets/pick-tap-options.ts';
import type { NixieClient } from '../types.ts';
import { runPress } from './run-press.ts';
import type { PressOptions } from './run-press.ts';
import type { PressEnd, TapEnd } from './types.ts';

export interface TappedPressOptions extends PressOptions {
  // told once the press waits for a tap, and again once it goes out with one
  readonly onWait: () => void;
  readonly onSend: () => void;

  // answers at the next press of the button that opens the sheet
  readonly waitForPress: () => Promise<void>;
}

// How many sheets one press may open. A second one covers options that nixie no longer knew, as after
// a restart.
const MOST_SHEETS = 2;

// Sends one press, and takes the passkey tap that nixie asks for, every time under the same ID.
export async function runTappedPress<Name extends OperationName>(
  nixie: NixieClient,
  name: Name,
  input: InputOf<Name>,
  options: TappedPressOptions,
): Promise<PressEnd<Name>> {
  let ended = await runPress(nixie, name, input, options);

  for (let sheets = 0; sheets < MOST_SHEETS && isWaitingForTap(ended); sheets += 1) {
    options.onWait();

    const hasPasskey = ended.kind !== 'needs-tap' || ended.hasPasskey;

    if (!hasPasskey) {
      const answer = await nixie.passkeys.request();

      if (answer === 'left') {
        return { kind: 'no-passkey' };
      }
    }

    const tapped = await readTap(nixie, { operation: name, input }, options.waitForPress);

    if (tapped.kind !== 'tapped') {
      return tapped;
    }

    options.onSend();

    ended = await runPress(nixie, name, input, { ...options, tap: tapped.tap });
  }

  // nixie wants yet another tap, so stop here and let you press again
  return ended.kind === 'needs-tap' ? { kind: 'tap-refused', why: 'lapsed' } : ended;
}

interface EndedPress {
  readonly kind: string;
  readonly why?: string;
}

function isWaitingForTap(ended: EndedPress): boolean {
  return (
    ended.kind === 'needs-tap' ||
    (ended.kind === 'tap-refused' && (ended.why === 'lapsed' || ended.why === 'unknown-challenge'))
  );
}

interface TappedAct {
  readonly operation: string;
  readonly input: unknown;
}

type AskedTap = ContractOutputs['session']['askTap'];

type InvalidInput = Extract<AskedTap, { kind: 'invalid' }>;

type TapRead =
  | TapEnd
  | InvalidInput
  | { readonly kind: 'tapped'; readonly tap: NonNullable<PressOptions['tap']> };

async function readTap(
  nixie: NixieClient,
  act: TappedAct,
  waitForPress: () => Promise<void>,
): Promise<TapRead> {
  const askTap = (): Promise<AskedTap> =>
    nixie.client.session.askTap({ purpose: { kind: 'act', ...act } });

  let asked = await askTap();

  let askedAtMs = nixie.now();

  while (asked.kind === 'asked') {
    const lock = asked.lock;

    // only a passkey with a copy of the lock's key can open something locked
    const tapOptions =
      lock === null || lock.opens === null
        ? asked.options
        : pickTapOptions(
            asked,
            lock.copies.map((copy) => copy.passkeyID),
          );

    if (tapOptions === null) {
      return { kind: 'lock-closed', why: 'no-copy' };
    }

    const prompted = await nixie.passkeys.prompts.tap(tapOptions);

    if (prompted.kind === 'answered') {
      const opened = await openTapKey(asked, prompted);

      if (opened.kind === 'lock-closed') {
        return opened;
      }

      return {
        kind: 'tapped',
        tap: {
          evidence: prompted.response,
          ...(opened.kind === 'opened' ? { key: opened.key } : {}),
        },
      };
    }

    if (prompted.kind !== 'needs-press') {
      return prompted.kind === 'cancelled'
        ? { kind: 'tap-cancelled' }
        : { kind: 'tap-refused', why: 'no-proof' };
    }

    await waitForPress();

    if (nixie.now() >= askedAtMs + asked.options.timeout) {
      asked = await askTap();

      askedAtMs = nixie.now();
    }
  }

  return asked;
}
