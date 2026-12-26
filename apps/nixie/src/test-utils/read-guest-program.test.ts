import { expect, test } from 'bun:test';
import { readGuestProgram } from './read-guest-program.ts';

test('it reads a program of its own for the model, for scripts and for pages', async () => {
  const model = await readGuestProgram('model-guest');
  const scripts = await readGuestProgram('script-guest');
  const pages = await readGuestProgram('page-guest');

  const texts = [model, scripts, pages].map((bytes) => new TextDecoder().decode(bytes));

  expect({
    scripts: texts.map((text) => text.includes('SCRIPT_ENGINE') || text.includes('quickjs')),
    pages: texts.map((text) => text.includes('HTMLRewriter')),
  }).toStrictEqual({ scripts: [false, true, false], pages: [false, false, true] });
});
