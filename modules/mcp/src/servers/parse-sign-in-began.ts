import { parseStored } from '@heynixie/kernel';
import type { ActionID } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { z } from 'zod';
import { MCP_KINDS } from '../constants.ts';
import type { SignInAccess } from '../types.ts';

const beganSchema = z.object({ signIn: z.string(), actionID: z.string() });

export function parseSignInBegan(payload: unknown): NonNullable<SignInAccess['begun']> {
  const began = parseStored(MCP_KINDS.signInBegan, beganSchema, payload);

  return { signIn: began.signIn, actionID: toTagged<ActionID>(began.actionID) };
}
