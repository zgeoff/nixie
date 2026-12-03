import { expect, test } from 'bun:test';
import { runAlwaysAllowAnswer } from './run-always-allow-answer';

test('it returns the rule that an always allow answer stores for the call', async () => {
  const entry = await runAlwaysAllowAnswer({
    tool: 'home.lights',
    input: { room: 'study', on: true },
  });

  expect(entry?.rule).toMatchObject({
    outcome: 'allow',
    tools: ['home.lights'],
    checks: [
      { arg: 'on', op: 'eq', value: true },
      { arg: 'room', op: 'eq', value: 'study' },
    ],
  });
});
