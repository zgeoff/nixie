import type { NixieClient } from '@heynixie/contract';
import type { Capability } from '@heynixie/kernel';
import type { NixieOperations } from '../start/build-nixie-features.ts';

// What a test writes to nixie with: the user's own capability, or the client of a signed-in device.
// The two type their inputs apart, so a caller of either branches on which it holds.
export type TestClient =
  | Pick<Capability<Pick<NixieOperations, TestOperation>>, 'act'>
  | NixieClient;

type TestOperation =
  | 'agent.transcript'
  | 'conversation.create-thread'
  | 'conversation.list'
  | 'conversation.read-thread'
  | 'conversation.send';

export interface TestModelOptions {
  readonly baseURL: string;
  readonly model: string;
  readonly effort: 'low' | 'medium';
  readonly contextWindow: number;
  readonly plan?: boolean;
}
