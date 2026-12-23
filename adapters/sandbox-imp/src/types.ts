interface ImpExit {
  readonly code: number | null;
  readonly signal: string | null;
}

export interface ImpExec {
  readonly started: Promise<unknown>;
  readonly stdout: ReadableStream<Uint8Array>;
  readonly stderr: ReadableStream<Uint8Array>;
  readonly write: (data: Uint8Array) => Promise<void>;
  readonly closeStdin: () => Promise<void>;
  readonly sendSignal: (signal: string) => void;
  readonly close: () => void;
  readonly exit: Promise<ImpExit>;
}

interface ImpExecOptions {
  readonly env: Readonly<Record<string, string>>;
  readonly cwd?: string;
  readonly killGraceMs: number;
}

// What an imp reaches: nothing, or the internet with the host's own addresses refused.
export type ImpPolicyMode = 'none' | 'public';

interface ImpCreateInput {
  readonly name: string;
  readonly image: string;
  readonly vcpus: number;
  readonly memoryMib: number;
  readonly diskMib: number;
  readonly labels: Readonly<Record<string, string>>;
  readonly policy: ImpPolicyMode;
}

type ImpState = 'creating' | 'error' | 'running' | 'sleeping' | 'stopped';

interface ImpRow {
  readonly name: string;
  readonly labels: Readonly<Record<string, string>>;
  readonly image: string;
  readonly state: ImpState;
}

export interface ImpRelayHandlers {
  readonly onData: (data: Uint8Array) => Promise<void> | void;
  readonly onEof: () => void;
  readonly onClose: (lost: boolean) => void;
}

export interface ImpRelay {
  readonly send: (data: Uint8Array) => boolean;
  readonly waitForRoom: () => Promise<void>;
  readonly sendEof: () => void;
  readonly close: () => void;
}

export interface ImpForward {
  readonly listening: Promise<unknown>;
  readonly ended: Promise<{ readonly kind: string }>;
  readonly stop: () => void;
}

export interface ImpFeatures {
  readonly hasBackupOptOut: boolean;

  // whether impd holds an imp with no network policy to no network at all
  readonly isEgressEnforced: boolean;

  // whether impd can give an imp the internet and refuse it the host's own addresses
  readonly hasPublicEgress: boolean;
}

interface ImpImage {
  readonly name: string;
  readonly digest: string;

  // the reference impd pulled the image from
  readonly ref: string;
}

// The calls to impd that the adapter makes, so a test can hold or fail one at a set moment.
export interface ImpPort {
  readonly readFeatures: (signal?: AbortSignal) => Promise<ImpFeatures>;
  readonly createImp: (input: ImpCreateInput) => Promise<void>;
  readonly listImps: () => Promise<readonly ImpRow[]>;

  // a name impd does not hold is no error
  readonly removeImp: (name: string) => Promise<void>;

  // null for a name impd does not hold
  readonly readImpState: (name: string) => Promise<ImpState | null>;

  // keeps the imp's disk; a name impd does not hold is no error
  readonly sleepImp: (name: string) => Promise<void>;
  readonly wakeImp: (name: string) => Promise<void>;
  readonly listImages: (signal?: AbortSignal) => Promise<readonly ImpImage[]>;
  readonly addImage: (image: ImpImage, signal?: AbortSignal) => Promise<void>;
  readonly openExec: (
    name: string,
    argv: readonly string[],
    options: ImpExecOptions,
  ) => Promise<ImpExec>;
  readonly openReverseForward: (
    name: string,
    guestPort: number,
    onConnection: (accept: (handlers: ImpRelayHandlers) => ImpRelay) => void,
  ) => ImpForward;
}

// An image as impd holds it: under a name, at the digest that its reference is pinned by.
export interface PinnedImage {
  readonly name: string;
  readonly ref: string;
}
