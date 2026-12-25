import { parseStored } from '@heynixie/kernel';
import type { ActionID } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { z } from 'zod';
import { MCP_KINDS } from '../constants.ts';

const signedInSchema = z.object({ actionID: z.string(), tokenRef: z.string() });

interface SignedIn {
  // The action that began the sign-in.
  readonly actionID: ActionID;
  readonly tokenRef: string;
}

export function parseSignedIn(payload: unknown): SignedIn {
  const signedIn = parseStored(MCP_KINDS.signedIn, signedInSchema, payload);

  return { actionID: toTagged<ActionID>(signedIn.actionID), tokenRef: signedIn.tokenRef };
}
