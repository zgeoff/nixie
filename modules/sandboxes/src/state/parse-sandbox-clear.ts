import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { SANDBOX_KINDS } from '../constants.ts';
import { SANDBOX_SCHEMAS } from './sandbox-schemas.ts';

// What a record of a sandbox keeps in the clear. Only its create and its place taken keep anything.
export type SandboxClear =
  | {
      readonly kind: typeof SANDBOX_KINDS.began;
      readonly clear: z.infer<typeof SANDBOX_SCHEMAS.began>;
    }
  | {
      readonly kind: typeof SANDBOX_KINDS.ready;
      readonly clear: z.infer<typeof SANDBOX_SCHEMAS.ready>;
    }
  | {
      readonly kind:
        | typeof SANDBOX_KINDS.slept
        | typeof SANDBOX_KINDS.woken
        | typeof SANDBOX_KINDS.leaving
        | typeof SANDBOX_KINDS.gone;
    };

// The one reader of what each record of a sandbox keeps in the clear, in every shape a kept store
// holds. A create that doesn't say what its network reaches, or whether its disk matters, is refused,
// because a guess could open the network or lose the disk.
export function parseSandboxClear(kind: string, clear: unknown): SandboxClear {
  return match(kind)
    .returnType<SandboxClear>()
    .with(SANDBOX_KINDS.began, (named) => ({
      kind: named,
      clear: parseStored(named, SANDBOX_SCHEMAS.began, clear),
    }))
    .with(SANDBOX_KINDS.ready, (named) => ({
      kind: named,
      clear: parseStored(named, SANDBOX_SCHEMAS.ready, clear),
    }))
    .with(
      SANDBOX_KINDS.slept,
      SANDBOX_KINDS.woken,
      SANDBOX_KINDS.leaving,
      SANDBOX_KINDS.gone,
      (named) => ({ kind: named }),
    )
    .otherwise(() => {
      throw new Error(`${kind} is not a sandboxes event kind`);
    });
}
