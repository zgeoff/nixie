import { expect, test } from 'bun:test';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { waitForQuiet } from '../../test-utils/wait-for-quiet.ts';
import { buildTestWire } from './build-test-wire.ts';
import type { Line } from './build-test-wire.ts';

test('it sends a wire to the office it names, and keeps the key and how the wire ended', async () => {
  const line: Line = {
    terms: {},
    attempt: (wire) => Promise.resolve(`${wire.office} has ${wire.text}`),
    look: null,
    attempts: [],
    looks: [],
    ended: [],
  };

  const host = await startTestHost({ features: [buildTestWire(line)] });

  await host.capability().act('wire.send', { text: 'north 7', office: 'north' });

  await waitForQuiet();

  expect({ attempts: line.attempts, looks: line.looks, ended: line.ended }).toStrictEqual({
    attempts: [expect.stringMatching(/\.0$/u)],
    looks: [],
    ended: [{ kind: 'done', sent: 'north has north 7', confirmedBy: null }],
  });
});
