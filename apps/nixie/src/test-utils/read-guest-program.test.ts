import { expect, test } from 'bun:test';
import { readGuestProgram } from './read-guest-program.ts';

test('it reads a program of its own for the model and for scripts', async () => {
  const model = await readGuestProgram('model-guest');
  const scripts = await readGuestProgram('script-guest');

  const texts = [model, scripts].map((bytes) => new TextDecoder().decode(bytes));

  expect(
    texts.map((text) => text.includes('SCRIPT_ENGINE') || text.includes('quickjs')),
  ).toStrictEqual([false, true]);
});
