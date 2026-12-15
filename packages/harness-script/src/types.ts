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
