import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { askToChange } from '../test-utils/ask-to-change.ts';
import type { ComputerHostOptions } from '../test-utils/start-computer-host.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest(options: ComputerHostOptions = {}) {
  const host = await startComputerHost(options);

  host.desktop.web.set('https://tide.example/', {});

  await host.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  const shot = await host.assistant.act('computer.screenshot', {});

  invariant(shot.kind === 'done', 'the screen is pictured');

  return { ...host, viewID: shot.value.viewID };
}

test.each([
  ['a text', { text: 'Dear Marlow,' }, { kind: 'text', text: 'Dear Marlow,' }],
  ['a key press', { keys: 'ctrl+s' }, { kind: 'keys', keys: 'ctrl+s' }],
])('it types %s', async (_case, typed, expected) => {
  const ctx = await setupTest();

  await ctx.assistant.act('computer.screen-type', { viewID: ctx.viewID, ...typed });

  expect(ctx.desktop.asked.at(-1)).toMatchObject({ kind: 'screen-type', typed: expected });
});

test.each([
  ['both a text and a key', { text: 'a', keys: 'Enter' }],
  ['neither', {}],
])('it refuses %s', async (_case, typed) => {
  const ctx = await setupTest();

  const result = await ctx.assistant.act('computer.screen-type', {
    viewID: ctx.viewID,
    ...typed,
  });

  expect(result.kind).toBe('invalid');
});

test.each([
  ['ctrl+L', 'use-browser-open'],
  ['ctrl+hyper', 'unknown-keys'],
])('it refuses the keys %s and asks nobody', async (keys, kind) => {
  const ctx = await setupTest({ policy: askToChange });
  const result = await ctx.assistant.act('computer.screen-type', { viewID: ctx.viewID, keys });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind } });
});

test('it refuses a text that holds a secret', async () => {
  const ctx = await setupTest({
    computer: { scanText: (text) => (text.includes('marlow') ? { rule: 'kept' } : null) },
  });

  const result = await ctx.assistant.act('computer.screen-type', {
    viewID: ctx.viewID,
    text: 'marlow',
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'holds-secret' } });
});
