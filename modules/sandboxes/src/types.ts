import type { ActionID, AttemptContext, FeatureNetwork, WiredTx } from '@heynixie/kernel';
import type {
  Guest,
  NetworkAccess,
  RuntimeSpec,
  SandboxLimits,
  SandboxRuntime,
} from '@heynixie/sandbox';

// A sandbox a feature has open. A disposable one goes when it closes; a persistent one sleeps once
// nobody has it open.
export interface OpenSandbox extends Guest, AsyncDisposable {
  // The same for each opening of one sandbox.
  readonly sandboxID: string;

  // Whether it starts from its image, with nothing from an earlier opening.
  readonly isNew: boolean;

  // Safe to call twice.
  readonly close: () => Promise<void>;
}

export interface SandboxKind {
  // One word of the feature's own, such as run.
  readonly name: string;
  readonly image: string;
  readonly limits: SandboxLimits;

  // Left out, the guest reaches nothing.
  readonly network?: NetworkAccess;

  // Answers what the guest sends to one port on its own loopback, such as to add a credential that
  // the guest never holds. It gets the persistent sandbox's key, or null for a disposable one. A
  // kind with public network has none.
  readonly answer?: (
    key: string | null,
    request: Request,

    // The network of the attempt or the step that opened a disposable sandbox. Null for one opened
    // for neither, and for a persistent one, which those who have it open share.
    opened: OpenedNetwork | null,
  ) => Promise<Response>;
}

export interface OpenedNetwork {
  readonly network: FeatureNetwork;
}

export interface DisposableKind extends SandboxKind {
  // How many may be open at once, counting one whose destroy failed until a retry destroys it. Left
  // out, there is no limit.
  readonly slots?: number;

  // What an open past the slots gets: wait, the default, waits its turn, and refuse answers null at
  // once.
  readonly whenFull?: 'wait' | 'refuse';
}

// Brings what matters from the old disk to the new one when the image or a limit changed, and
// throws unless the new one holds it all. The old sandbox goes only after it returns. Each command it
// runs ends within 120 seconds, and the whole has no limit.
export type CarryOver = (from: Guest, to: Guest) => Promise<void>;

export interface PersistentKind extends SandboxKind {
  // Null when the kind keeps nothing that matters, so a sandbox that nobody opens for a day goes.
  readonly carryOver: CarryOver | null;

  // How long a sandbox stays awake after the last one closes it, so an open in that time finds it as
  // it was. Left out, it sleeps at once.
  readonly idleMs?: number;

  // The one guest account that may open encrypted connections, of a kind with public network. Its
  // driver has nixie scan each request before it is encrypted. Left out, no account may.
  readonly tunnelAccount?: string;
}

// What a sandbox is opened for, which ends its use when it ends. A kind with public network opens
// only for an attempt or an action whose contacts are 'any'.
type OpenedFor =
  | {
      // The context as the attempt got it. It is a Pick, because the context of one feature doesn't
      // fit that of another.
      readonly attempt: Pick<AttemptContext, 'network' | 'signal'>;
      readonly step?: never;
      readonly action?: never;
    }

  // A thread's step.
  | {
      readonly step: { readonly network: FeatureNetwork; readonly stopped: AbortSignal };
      readonly attempt?: never;
      readonly action?: never;
    }

  // One of the feature's own actions, already done, for a live connection such as your own view of a
  // desktop.
  | { readonly action: ActionID; readonly attempt?: never; readonly step?: never }

  // Work that goes nowhere, such as a code run.
  | { readonly attempt?: never; readonly step?: never; readonly action?: never };

export type OpenOptions = OpenedFor & {
  // Ends a wait, and the sandbox's use: an abort closes it, whatever runs in it.
  readonly signal?: AbortSignal;
};

export interface DisposableSandboxes {
  readonly open: (options?: OpenOptions) => Promise<OpenSandbox>;
}

// A disposable kind that refuses when full.
export interface RefusingSandboxes {
  // Null at once when every slot is taken, with nothing made.
  readonly open: (options?: OpenOptions) => Promise<OpenSandbox | null>;
}

// What an open answers while the key's files move to a new image. One that waits never answers then.
export interface MovingAnswers {
  readonly wait: never;
  readonly refuse: null;
}

export type PersistentOpenOptions<When extends keyof MovingAnswers = keyof MovingAnswers> =
  OpenOptions & {
    // wait, the default, waits for the move, and refuse answers null at once.
    readonly whenMoving?: When;
  };

export interface PersistentSandboxes {
  // Finds the key's sandbox and wakes it, or makes it. Those who have it open share it.
  readonly open: <When extends keyof MovingAnswers = 'wait'>(
    key: string,
    options?: PersistentOpenOptions<When>,
  ) => Promise<OpenSandbox | MovingAnswers[When]>;

  // Gives the key's sandbox up, with everything in it, once this transaction commits.
  readonly remove: (wired: WiredTx, key: string) => Promise<void>;
}

export interface SandboxesTables {
  readonly sandboxes_sandboxes: {
    sandbox_id: string;
    kind: string;
    key: string | null;
    state: SandboxRow['state'];
    spec: string;

    // 1 when losing its disk would lose something, so only a replacement or a remove ends it.
    matters: number;

    // 1 from its create or a wake until it sleeps, so each sleep and wake has one record.
    is_awake: number;

    // When it went to sleep, which outlasts a restart, and null while it is awake.
    slept_at_ms: number | null;
  };
}

export interface SandboxesScope {
  readonly name: 'sandboxes';
  readonly tables: SandboxesTables;
  readonly subjects: 'sandboxes.sandbox';
}

export interface SandboxRow {
  readonly id: string;

  // <owner>.<name>, such as press.run.
  readonly kind: string;
  readonly key: string | null;
  readonly state: 'began' | 'ready' | 'leaving';
  readonly spec: RuntimeSpec;
  readonly matters: boolean;
  readonly isAwake: boolean;
  readonly sleptAtMs: number | null;
}

// How the sandbox host is, from the last thing it said.
export interface SandboxHost {
  readonly isReady: boolean;

  // Null until the host first answers.
  readonly lastAnswerAtMs: number | null;

  // The runtime's own message, and null while the host is ready.
  readonly reason: string | null;
}

// What the runtime failed to do, for the operator. A caller of a failed create or wake may know only
// that it has no sandbox, and nobody waits on a destroy, a sleep, an image or a carry-over.
export type SandboxFailure =
  | { readonly doing: 'take-image'; readonly image: string; readonly error: unknown }
  | { readonly sandboxID: string; readonly doing: 'destroy' | 'sleep'; readonly error: unknown }
  | {
      readonly sandboxID: string;
      readonly doing: 'create' | 'wake' | 'carry-over' | 'answer';

      // <owner>.<name>, such as press.run.
      readonly kind: string;
      readonly error: unknown;
    };

// A runtime whose host did not answer at start, or could not serve yet.
export interface LateRuntime {
  // Why there was no runtime at start.
  readonly reason: string;

  // Asks the host again. It rejects with the reason until the host can hold nixie's sandboxes.
  readonly connect: (signal: AbortSignal) => Promise<SandboxRuntime>;
}

// A request of a guest as the scan sees it, before it goes anywhere.
export interface GuestRequest {
  readonly url: string;
  readonly headers: string;
  readonly body: string;

  // Whether it comes from the account in tunnelAccount.
  readonly isPage: boolean;
}

// Names the rule that keeps the request in, or null when it may go. One that throws keeps it in.
export type GuestScan = (request: GuestRequest) => { readonly rule: string } | null;

export interface GuestProxyRequest {
  readonly scan: GuestScan;
  readonly canTunnel: boolean;

  // Cuts every connection and lets no more through, while the port stays taken.
  readonly signal: AbortSignal;
}

interface GuestProxy {
  readonly port: number;

  // Frees the port.
  readonly close: () => void;
}

// The proxies that sandboxes with public network leave through, which the network adapter builds.
// Each listens on the host's loopback.
export interface GuestProxies {
  readonly start: (options: GuestProxyRequest) => Promise<GuestProxy>;
}
