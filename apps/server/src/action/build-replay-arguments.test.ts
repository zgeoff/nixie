import { expect, test } from 'bun:test';
import { buildReplayArguments } from './build-replay-arguments';

test('#buildReplayArguments sets the amount that the lift charged under the declared name', () => {
  const args = buildReplayArguments({ item: 'one font licence' }, { amount: 'charged' }, 8_981_600);

  expect(args).toStrictEqual({ item: 'one font licence', charged: 8.9816 });
});

test('#buildReplayArguments leaves the arguments as they are for a call no lift charged', () => {
  const args = buildReplayArguments({ item: 'one font licence' }, { amount: 'charged' }, null);

  expect(args).toStrictEqual({ item: 'one font licence' });
});

test('#buildReplayArguments leaves the arguments as they are for a tool that declares no amount', () => {
  const args = buildReplayArguments({ to: 'team' }, { amount: null }, 4_000_000);

  expect(args).toStrictEqual({ to: 'team' });
});
