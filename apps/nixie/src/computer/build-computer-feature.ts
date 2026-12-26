import { createComputer } from '@heynixie/computer';
import type { ChallengeSolver, ComputerOptions } from '@heynixie/computer';
import type { NixieRuntime } from '../types.ts';

// The assistant's computer: the runtime that the sandboxes service makes it on, which holds the image
// under its name.
export interface NixieComputer {
  readonly runtime: NixieRuntime;
  readonly image: string;
}

// What the deployment sets for the pages that the computer opens.
export interface NixieComputerSettings {
  // Null hands every challenge of a page to you.
  readonly solver: ChallengeSolver | null;

  // The language that sites see, such as en-AU, or null for the browser's own.
  readonly locale: string | null;

  // How long a take-over lasts with no input, or null for 30 minutes.
  readonly handBackAfterMs: number | null;

  // How long an ask to take over stands, or null for an hour.
  readonly handOverLapsesAfterMs: number | null;
}

type OwnOption =
  | 'handBackAfterMs'
  | 'handOverLapsesAfterMs'
  | 'image'
  | 'limits'
  | 'locale'
  | 'passwordFieldText'
  | 'solver';

export interface ComputerWiring extends Omit<ComputerOptions, OwnOption> {
  readonly computer: NixieComputer | undefined;
  readonly settings: NixieComputerSettings | undefined;
}

const LIMITS = { vcpus: 2, memoryMiB: 1536, diskMiB: 24_576 };
const DEFAULT_HAND_BACK_AFTER_MS = 30 * 60_000;
const DEFAULT_HAND_OVER_LAPSES_AFTER_MS = 60 * 60_000;

const PASSWORD_FIELD_TEXT =
  'The control takes a password, which you never type. Sign in with an account of the vault with vault_sign_in, sign up for a new one with vault_sign_up, or ask for a person with computer_hand_over.';

// The computer as the distribution wires it. Without an image it opens no sandbox, and its page says
// that nixie has no computer.
export function buildComputerFeature(wiring: ComputerWiring) {
  const { computer, settings, ...options } = wiring;
  const locale = settings?.locale ?? null;

  return createComputer({
    ...options,
    image: computer?.image ?? null,
    limits: LIMITS,
    solver: settings?.solver ?? null,
    passwordFieldText: PASSWORD_FIELD_TEXT,
    handBackAfterMs: settings?.handBackAfterMs ?? DEFAULT_HAND_BACK_AFTER_MS,
    handOverLapsesAfterMs: settings?.handOverLapsesAfterMs ?? DEFAULT_HAND_OVER_LAPSES_AFTER_MS,
    ...(locale === null ? {} : { locale }),
  });
}
