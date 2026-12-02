import type { JSONObject } from '@heynixie/log/records';

// Where a tool call stands in the model's work: the context the model ran it in, which changes
// once the model can no longer hold what it read before, and the model response it came in.
export interface CallPlace {
  readonly contextKey: string;

  // null for a call with no tool-use ID, or whose response the endpoint did not learn in the wait
  readonly response: string | null;
}

// what a call carries that places it: its tool-use ID and the MCP _meta it came with
export interface PlacedCall {
  readonly toolUseID: string | null;
  readonly meta: JSONObject;
}

export type ReadCallPlace = (call: PlacedCall, waitMs: number) => Promise<CallPlace>;

// What one guest turn under a token reports about where its calls stand.
export interface GuestTurnPlace {
  // the guest reported a tool use of the model's own chain, in the response of this ID
  readonly noteToolUse: (use: ToolUseNote) => void;

  // the model's runtime compacted its context inside the turn
  readonly noteContextReset: () => void;
}

export interface ToolUseNote {
  readonly responseID: string;
  readonly toolUseID: string;
}

export interface ContextSpec {
  // whether the harness keeps the model's context between guest turns as a session
  readonly keepsSession: boolean;

  // the key of the session the step runs on, or null for a token with no session
  readonly sessionKey: string | null;

  // the step's run ID, or the run's own ID for the run's own token
  readonly runKey: string;
}

export interface KeptResponse {
  readonly key: string;
  readonly toolUseIDs: readonly string[];
}
