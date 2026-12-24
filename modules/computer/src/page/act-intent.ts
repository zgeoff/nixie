import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { z } from 'zod';
import { readControl } from '../state/read-control.ts';
import type { ComputerScope } from '../types.ts';

// What every act of the desktop keeps with its send.
export const actIntent = {
  actionID: z.string(),

  // Null until something first opened the desktop.
  desktopID: z.string().nullable(),

  // The thread that asked, or null when none did.
  threadID: z.string().nullable(),
};

export type ActIntent = z.infer<z.ZodObject<typeof actIntent>>;

export async function readActIntent(
  tx: ReadTx<ComputerScope> & {
    readonly action: Pick<ActionOrigin, 'cause'> & { readonly id: string };
  },
): Promise<ActIntent> {
  const control = await readControl(tx);

  return {
    actionID: tx.action.id,
    desktopID: control?.desktop_id ?? null,
    threadID: findAskingThread(tx.action.cause),
  };
}
