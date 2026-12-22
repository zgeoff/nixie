import type { Clock } from '@heynixie/clock';
import type { CaptchaSolver, computerConfigSchema } from '@heynixie/connectors/computer';
import type { Secrets } from '@heynixie/credentials';
import { makeCapsolverSolver } from '@heynixie/solver-capsolver';
import type { z } from 'zod';

type CaptchaSolverSection = NonNullable<z.infer<typeof computerConfigSchema>['captcha_solver']>;

export interface CaptchaSolverPowers {
  readonly secrets: Pick<Secrets, 'readSetting'>;

  // the fetch that every request to the solving service leaves by
  readonly fetch: typeof fetch;

  // the clock that the solver's polling waits on
  readonly clock: Clock;
}

// The CAPTCHA solver of the computer, or undefined when the config sets no solver.
export function readCaptchaSolver(
  section: CaptchaSolverSection | undefined,
  powers: CaptchaSolverPowers,
): CaptchaSolver | undefined {
  if (section === undefined) {
    return undefined;
  }

  return makeCapsolverSolver({
    key: readCaptchaSolverKey(section, powers.secrets),
    fetch: powers.fetch,
    clock: powers.clock,
  });
}

// Replaces the section's key reference with the value of the settings entry it names. The error
// quotes no value.
function readCaptchaSolverKey(
  section: CaptchaSolverSection,
  secrets: Pick<Secrets, 'readSetting'>,
): string {
  if (!section.key.startsWith('deployment:')) {
    return section.key;
  }

  return secrets.readSetting(section.key, 'computer.captcha_solver.key');
}
