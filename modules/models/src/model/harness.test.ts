import { expectTypeOf, test } from 'bun:test';
import type { AgentSDKProfile } from '../agent/agent-sdk-harness-definition';
import type { LoopProfile } from '../loop/loop-harness-definition';
import type { HarnessDefinition, HarnessSession } from './harness';

test('it types the session of a harness without resume as null', () => {
  expectTypeOf<HarnessDefinition<'loop', LoopProfile>['session']>().toBeNull();
});

test('it types the session of a harness with resume as a session', () => {
  expectTypeOf<
    HarnessDefinition<'agent-sdk', AgentSDKProfile>['session']
  >().toEqualTypeOf<HarnessSession>();
});
