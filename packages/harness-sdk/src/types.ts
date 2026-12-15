import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { Closable, Execute, Run } from '@heynixie/core';

// The harness contract from contract.md. Core doesn't export it, so each harness declares the same
// shapes.
export interface TurnRecord {
  model: string;
  tools: string[];
  calls: { code: string; run: Run }[];
  reply: string;
}

export interface Session extends Closable {
  ask: (text: string) => Promise<TurnRecord>;
}

export type Listen = (execute: Execute, signal: AbortSignal) => Promise<Session>;

export interface QueryParams {
  prompt: string;
  options: Options;
}

export type Query = (params: QueryParams) => AsyncIterable<SDKMessage>;

export interface HarnessSettings {
  // An empty folder the session may treat as home, config and working directory.
  workDir: string;

  // The Claude plan token. It reaches only the Claude Code subprocess environment; the init probe
  // passes none.
  oauthToken: string | undefined;
  path: string;
}

// What the SDK reported about one turn, so the owner can check visibility without a model.
export interface Evidence {
  requestedModel: string;
  initModel: string;
  apiKeySource: string;
  visibleTools: string[];
  mcpServers: { name: string; status: string }[];
  skills: string[];
  plugins: string[];
  toolUses: string[];
  responseModels: string[];
  usageModels: string[];
  denied: string[];
}

export type TurnOutcome = 'replied' | 'refused' | 'blocked' | 'failed';

export interface TurnState {
  reply: string;
  outcome: TurnOutcome | 'pending';
  reason: string;
  evidence: Evidence;
}

export interface SDKTurnRecord extends TurnRecord {
  outcome: TurnOutcome;
  reason: string;
  evidence: Evidence;
}

export interface SDKSession extends Closable {
  ask: (text: string) => Promise<SDKTurnRecord>;
}

export type SDKListen = (execute: Execute, signal: AbortSignal) => Promise<SDKSession>;
