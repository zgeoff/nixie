import type {
  ActAnswer,
  BackupAnswer,
  ExportAnswer,
  HealthAnswer,
  HostAction,
  OperatorCode,
  PasskeysAnswer,
  RenameAnswer,
  RevokePasskeyAnswer,
  SessionsAnswer,
  StageBackupAnswer,
} from '@heynixie/contract/host';
import type { HTTPTransport } from '@heynixie/http-surface';
import type { Clock, HealthPort, Log } from '@heynixie/kernel';

export interface ListenAddress {
  readonly hostname: string;

  // 0 picks a free port.
  readonly port: number;
}

export interface ServeStartingOptions {
  // Null opens the host socket alone.
  readonly listen: ListenAddress | null;

  // The folder of the web client's build. Null serves the API alone.
  readonly webDir: string | null;
  readonly socketPath: string;

  // Times how long a stop waits for the last answers to leave.
  readonly clock: Clock;

  // Hears of each request that failed in a way nixie did not expect, by the class of its error alone.
  readonly log: Log;
}

// What the operator's commands run on the host.
export interface HostCommands {
  readonly issueCode: () => Promise<OperatorCode>;

  // Each part and what is wrong with it, from memory. The network gets the status word alone.
  readonly readHealth: () => HealthAnswer;

  // Left out where a distribution has no such command, and the call answers UNSUPPORTED.
  readonly backup?: (folder: string) => Promise<BackupAnswer>;
  readonly stageBackup?: () => Promise<StageBackupAnswer>;
  readonly exportLog?: (path: string) => Promise<ExportAnswer>;
  readonly listSessions?: () => Promise<SessionsAnswer>;
  readonly renameSession?: (sessionID: string, deviceName: string) => Promise<RenameAnswer>;
  readonly listPasskeys?: () => Promise<PasskeysAnswer>;
  readonly revokePasskey?: (passkeyID: string) => Promise<RevokePasskeyAnswer>;

  // Null for an operation that no host command runs, which answers UNSUPPORTED too.
  readonly act?: (action: HostAction) => Promise<ActAnswer | null>;
}

// The parts of a host that runs.
export interface AttachedParts {
  // Null for a distribution that serves no network, which gives no address to listen on.
  readonly web: HTTPTransport | null;
  readonly health: HealthPort;
  readonly commands: HostCommands;
}

export interface Listening {
  // The port it serves on, or null with no address to listen on.
  readonly port: number | null;

  // Serves the host. Until then health answers unready, and anything else is refused as starting.
  readonly attach: (parts: AttachedParts) => void;

  // Ends every feed and connection, and refuses each new web request and host command. One under way
  // goes on, so the host can stop before its answers are cut.
  readonly endRequests: () => void;

  // Lets the last answers leave, then closes the port and the socket.
  readonly stop: () => Promise<void>;
}

export interface ServeRefusal {
  readonly kind: 'refused';
  readonly reason: 'already-running' | 'host-socket' | 'port';
  readonly detail: string;
}

export type ServedStart =
  | { readonly kind: 'serving'; readonly listening: Listening }
  | ServeRefusal;
