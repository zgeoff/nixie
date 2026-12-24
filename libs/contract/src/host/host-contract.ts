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
      'no-root-key-path',
      'no-root-key',
      'files-missing',
    ]),
    detail: z.string(),
  }),
]);

export type BackupAnswer = z.output<typeof backupAnswer>;

const exportAnswer = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('written'), events: z.int(), gaps: z.int(), withheld: z.int() }),

  // The user's rules ask first, so nixie writes the file only once the user approves.
  z.object({ kind: z.literal('asked') }),
  z.object({
    kind: z.literal('refused'),
    reason: z.enum([
      'not-absolute',
      'path-exists',
      'no-parent',
      'path-reserved',
      'unwritable',
      'denied',
      'failed',
    ]),
    detail: z.string(),
  }),
]);

export type ExportAnswer = z.output<typeof exportAnswer>;

const stageBackupAnswer = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('staging') }),

  // The user's rules ask first, so nixie makes the backup only once the user approves.
  z.object({ kind: z.literal('asked') }),
  z.object({
    kind: z.literal('refused'),
    reason: z.enum(['off', 'set-waits', 'restore-waits', 'denied', 'failed']),
    detail: z.string(),
  }),
]);

export type StageBackupAnswer = z.output<typeof stageBackupAnswer>;

const placeCommand = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('list') }),
  z.object({ kind: z.literal('mark-known'), place: z.string(), name: z.string().optional() }),
  z.object({ kind: z.literal('unmark'), placeID: z.string() }),
]);

export type PlaceCommand = z.output<typeof placeCommand>;

const listedPlace = z.object({
  // Null for one of the user's own places, which nothing stores.
  placeID: z.string().nullable(),

  // Null when its record is damaged.
  place: z.string().nullable(),
  kind: z.string(),
  level: z.string(),
  name: z.string().nullable(),
  addedBy: z.string().nullable(),
  addedAtMs: z.number().nullable(),
});

const placeAnswer = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('listed'),
    places: z.array(listedPlace),
  }),

  // isNew is false for a place that the list held already.
  z.object({ kind: z.literal('marked'), placeID: z.string(), isNew: z.boolean() }),
  z.object({ kind: z.literal('unmarked') }),

  // A rule of the user's asks first, so nothing changes until the user approves.
  z.object({ kind: z.literal('asked') }),
  z.object({ kind: z.literal('refused'), reason: z.string(), detail: z.string() }),
]);

export type PlaceAnswer = z.output<typeof placeAnswer>;

const operatorCode = z.object({ code: z.string(), expiresAtMs: z.int() });

export type OperatorCode = z.output<typeof operatorCode>;

const healthPart = z.discriminatedUnion('isReady', [
  z.object({ part: z.string(), isReady: z.literal(true), note: z.string().optional() }),
  z.object({ part: z.string(), isReady: z.literal(false), reason: z.string() }),
]);

const healthAnswer = z.object({
  status: z.enum(['ready', 'degraded', 'unready']),

  // Empty while nixie starts and once it begins to stop.
  parts: z.array(healthPart),
});

export type HealthAnswer = z.output<typeof healthAnswer>;

// Every call but health answers STARTING until the host runs, and once it begins to stop.
const hostCall = oc.errors({
  STARTING: { message: 'nixie is starting or stopping; run the command again once it serves' },
});

// A distribution may have no such command.
const optionalCall = hostCall.errors({
  UNSUPPORTED: { message: 'this nixie has no such command' },
});

// What the operator may ask the running host for over its socket. None of it is served on the
// network.
export const hostContract = {
  // How nixie is, from the moment it opens the socket, which is before it opens the store.
  health: oc.input(z.object({})).output(healthAnswer),

  // A code that enrols one device, whether or not another device is signed in.
  issueCode: hostCall.input(z.object({})).output(operatorCode),

  // An empty answer, so a caller can tell a host that answers from a socket that never does before
  // it asks for work with a long deadline.
  ping: hostCall.input(z.object({})).output(z.object({})),

  // A copy of the store the host holds, into a new folder named by its absolute path. A backup is
  // machine work, like the copy before an upgrade, so it runs no operation and meets no rule.
  backup: optionalCall.input(z.object({ folder: z.string() })).output(backupAnswer),

  // A backup for the job that ships them, ahead of the schedule. It returns before the copy is made.
  stageBackup: optionalCall.input(z.object({})).output(stageBackupAnswer),

  // The places the user knows and blocks: every one of them, a new known one, or one taken off.
  places: optionalCall.input(placeCommand).output(placeAnswer),

  // The whole log in clear text, into a new file named by its absolute path. The rules judge it like
  // any other action.
  exportLog: optionalCall.input(z.object({ path: z.string() })).output(exportAnswer),
};
