import { expect, test } from 'bun:test';
import { buildTestOrdinary } from './build-test-ordinary.ts';

test('it gives each thread the shed agent, with overrides on top', () => {
  const built = buildTestOrdinary({ slots: 4 });

  expect(built).toStrictEqual({
    isUser: expect.any(Function),
    initialAgentID: 'shed-agent',
    readAgentID: expect.any(Function),
    readAgentName: expect.any(Function),
    resolveAgent: expect.any(Function),
    scrubText: expect.any(Function),
    giveWithoutRecipients: expect.any(Function),
    stopMembershipTriggers: expect.any(Function),
    readMembershipTriggers: expect.any(Function),
    slots: 4,
  });
});
