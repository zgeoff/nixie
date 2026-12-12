import { expect, test } from 'bun:test';
import { buildGuestCommand } from './build-guest-command';

test("it runs the harness guest's turn file from the image", () => {
  expect(
    buildGuestCommand({ id: 'imp' }, { package: 'example', entries: { turn: 'run-turn' } }),
  ).toStrictEqual({
    argv: ['bun', '--no-install', '/app/example/run-turn.js'],
    env: { HOME: '/home/nixie' },
  });
});

test("it runs the harness guest's turn file from the checkout on the process sandbox", () => {
  expect(
    buildGuestCommand({ id: 'process' }, { package: 'example', entries: { turn: 'run-turn' } }),
  ).toStrictEqual({
    argv: [process.execPath, expect.toEndWith('/guests/example/src/run-turn.ts')],
    env: {},
  });
});
