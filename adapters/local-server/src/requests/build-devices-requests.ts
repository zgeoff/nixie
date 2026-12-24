import type {
  PasskeysAnswer,
  RenameAnswer,
  RevokePasskeyAnswer,
  SessionsAnswer,
} from '@heynixie/contract/host';
import { requestLongHost } from './request-long-host.ts';
import type { LongHostAnswer, LongHostCall } from './request-long-host.ts';

// Each is one short transaction, which waits only for the writes before it.
const DEVICES_TIMEOUT_MS = 60_000;

interface SessionRename {
  readonly sessionID: string;
  readonly deviceName: string;
}

interface PasskeyRemoval {
  readonly passkeyID: string;
}

export interface DevicesRequests {
  readonly listSessions: () => Promise<LongHostAnswer<SessionsAnswer>>;
  readonly renameSession: (input: SessionRename) => Promise<LongHostAnswer<RenameAnswer>>;
  readonly listPasskeys: () => Promise<LongHostAnswer<PasskeysAnswer>>;
  readonly revokePasskey: (input: PasskeyRemoval) => Promise<LongHostAnswer<RevokePasskeyAnswer>>;
}

// Asks the running host for its browsers and passkeys, and changes them, over its socket.
export function buildDevicesRequests(socketPath: string, send: typeof fetch): DevicesRequests {
  const request = <Answer>(call: LongHostCall<Answer>['call']) =>
    requestLongHost({ socketPath, send, deadlineMs: DEVICES_TIMEOUT_MS, call });

  return {
    listSessions: () => request((client, signal) => client.listSessions({}, { signal })),
    renameSession: (input) => request((client, signal) => client.renameSession(input, { signal })),
    listPasskeys: () => request((client, signal) => client.listPasskeys({}, { signal })),
    revokePasskey: (input) => request((client, signal) => client.revokePasskey(input, { signal })),
  };
}
