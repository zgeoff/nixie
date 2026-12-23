import type { Guest, RuntimeSpec } from '@heynixie/sandbox';

// A sandbox that someone has open, or that stays awake for the next one, and how many have it.
export interface Opened {
  readonly id: string;
  readonly guest: Guest;
  readonly isNew: boolean;
  count: number;

  // Ends the wait before its sleep, while nobody has it open.
  idle: AbortController | null;
}

export interface Move {
  // The sandbox whose files move.
  readonly id: string;
  readonly end: () => void;

  // Settles once the key's own sandbox is known again, new or old.
  readonly decided: Promise<void>;

  // Settles once nothing of the move uses either sandbox.
  readonly done: Promise<void>;
}

export interface KeyHold {
  opened: Opened | null;
  closedAtMs: number | null;

  // A sleep still going after a wake that failed or a move. It holds no turn, so only an open of the
  // same sandbox waits for it.
  sleeping: { readonly id: string; readonly done: Promise<void> } | null;
  move: Move | null;

  // A move failed, and nobody has used the sandbox since, so another would only fail again.
  hasFailedMove: boolean;

  // Opens and closes of one key take turns, with the start of a move and its switch.
  turn: Promise<unknown>;
}

export interface NotedSandbox {
  readonly id: string;
  readonly spec: RuntimeSpec;
  readonly isAwake: boolean;
}
