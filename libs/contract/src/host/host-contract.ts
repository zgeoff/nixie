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

const actAnswer = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('done'), value: z.unknown() }),

  // The user's rules ask first, so it runs only once the user approves.
  z.object({ kind: z.literal('asked') }),
  z.object({ kind: z.literal('refused'), detail: z.string() }),

  // nixie stopped once it had begun, so part of it may have run.
  z.object({ kind: z.literal('unfinished'), detail: z.string() }),
]);

export type ActAnswer = z.output<typeof actAnswer>;

const hostAction = z.object({ operation: z.string(), input: z.record(z.string(), z.unknown()) });

export type HostAction = z.output<typeof hostAction>;

// Your rules ask first, so nixie does nothing until you approve it.
const askedCommand = z.object({ kind: z.literal('asked') });
const refusalReason = z.enum(['not-found', 'needed', 'invalid', 'denied', 'failed']);

const refusedCommand = z.object({
  kind: z.literal('refused'),
  reason: refusalReason,
  detail: z.string(),
});

const nullableText = z.string().nullable();
const nullableTimeMs = z.int().nullable();

const listedSession = z.object({
  sessionID: z.string(),
  sessionKind: z.string(),

  // Null when nixie can't read the sealed name.
  deviceName: nullableText,
  createdAtMs: z.int(),
  lastUsedAtMs: z.int(),

  // The session whose code signed this one in, or null for a code from the host.
  issuedOn: nullableText,
  lock: z.enum(['open', 'by-user', 'idle']),
});

const listedSessions = z.object({ kind: z.literal('done'), value: z.array(listedSession) });
const sessionsAnswer = z.discriminatedUnion('kind', [listedSessions, askedCommand, refusedCommand]);

export type SessionsAnswer = z.output<typeof sessionsAnswer>;

const renamedSession = z.object({ kind: z.literal('done'), value: z.null() });
const renameAnswer = z.discriminatedUnion('kind', [renamedSession, askedCommand, refusedCommand]);

export type RenameAnswer = z.output<typeof renameAnswer>;

const listedPasskey = z.object({
  passkeyID: z.string(),

  // Null when nixie can't read the sealed label.
  label: nullableText,
  isSynced: z.boolean(),
  allowedBy: z.enum(['host-code', 'passkey']),
  addedAtMs: z.int(),
  lastUsedAtMs: nullableTimeMs,
  endedAtMs: nullableTimeMs,

  // What only this passkey opens. While it names anything, the passkey can't be removed.
  neededFor: z.array(z.string()),
});

const listedPasskeys = z.object({ kind: z.literal('done'), value: z.array(listedPasskey) });
const passkeysAnswer = z.discriminatedUnion('kind', [listedPasskeys, askedCommand, refusedCommand]);

export type PasskeysAnswer = z.output<typeof passkeysAnswer>;

const endedPasskey = z.object({ endedAtMs: z.int() });
const revokedPasskey = z.object({ kind: z.literal('done'), value: endedPasskey });

const revokePasskeyAnswer = z.discriminatedUnion('kind', [
  revokedPasskey,
  askedCommand,
  refusedCommand,
]);

export type RevokePasskeyAnswer = z.output<typeof revokePasskeyAnswer>;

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

  // The whole log in clear text, into a new file named by its absolute path. The rules judge it like
  // any other action.
  exportLog: optionalCall.input(z.object({ path: z.string() })).output(exportAnswer),

  // One of the few operations that a distribution lends its host commands, such as a pause. Any other
  // name answers UNSUPPORTED. The rules judge it like any other action.
  act: optionalCall.input(hostAction).output(actAnswer),

  // The signed-in browsers, oldest first.
  listSessions: optionalCall.input(z.object({})).output(sessionsAnswer),
  renameSession: optionalCall
    .input(z.object({ sessionID: z.string(), deviceName: z.string() }))
    .output(renameAnswer),

  // Every passkey, removed ones too, oldest first.
  listPasskeys: optionalCall.input(z.object({})).output(passkeysAnswer),

  // Takes no tap, so it works once every passkey is lost.
  revokePasskey: optionalCall
    .input(z.object({ passkeyID: z.string() }))
    .output(revokePasskeyAnswer),
};
