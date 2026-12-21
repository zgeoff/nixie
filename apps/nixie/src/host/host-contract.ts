import { oc } from '@orpc/contract';
import { z } from 'zod';

const backupAnswer = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('written'), copyID: z.string(), copyMs: z.number() }),
  z.object({
    kind: z.literal('refused'),
    reason: z.enum([
      'not-absolute',
      'folder-exists',
      'no-parent',
      'folder-reserved',
      'no-files-folder',
    ]),
    detail: z.string(),
  }),
]);

export type BackupAnswer = z.output<typeof backupAnswer>;

// What the operator may ask the running host for over its socket. None of it is served on the
// network.
export const hostContract = {
  // A code that enrols one device, whether or not another device is signed in.
  issueCode: oc.input(z.object({})).output(z.object({ code: z.string(), expiresAtMs: z.int() })),

  // An empty answer, so a caller can tell a host that answers from a socket that never does before
  // it asks for work with a long deadline.
  ping: oc.input(z.object({})).output(z.object({})),

  // A copy of the store the host holds, into a new folder named by its absolute path. A backup is
  // machine work, like the copy before an upgrade, so it runs no operation and meets no rule.
  backup: oc.input(z.object({ folder: z.string() })).output(backupAnswer),
};
