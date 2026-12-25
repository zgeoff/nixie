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
}

type OwnOption = 'image' | 'limits' | 'solver' | 'locale';

export interface ComputerWiring extends Omit<ComputerOptions, OwnOption> {
  readonly computer: NixieComputer | undefined;
  readonly settings: NixieComputerSettings | undefined;
}

const LIMITS = { vcpus: 2, memoryMiB: 1536, diskMiB: 24_576 };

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
    ...(locale === null ? {} : { locale }),
  });
}
