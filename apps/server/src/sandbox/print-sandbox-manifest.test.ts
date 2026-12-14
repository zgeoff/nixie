import { expect, test } from 'bun:test';
import { printSandboxManifest } from './print-sandbox-manifest';

function setupTest() {
  return {
    loop: { name: 'nixie-loop-aaaaaaaaaaaa', ref: 'r/c@sha256:aa' },
    fetch: { name: 'nixie-fetch-bbbbbbbbbbbb', ref: 'r/f@sha256:bb' },
  };
}

test('it prints every image when it takes no needs', () => {
  const ctx = setupTest();
  const images = { fetch: ctx.fetch, loop: ctx.loop };

  expect(printSandboxManifest(images, null)).toBe(JSON.stringify(images));
});

test('it prints only the needed images', () => {
  const ctx = setupTest();
  const images = { fetch: ctx.fetch, loop: ctx.loop };

  const printed = printSandboxManifest(images, [
    { key: 'loop', neededBy: 'the profile chat on the loop harness' },
  ]);

  expect(printed).toBe(JSON.stringify({ loop: ctx.loop }));
});

test('it refuses a need that the images lack', () => {
  const ctx = setupTest();
  const needs = [{ key: 'fetch', neededBy: 'the web_fetch part' }] as const;

  expect(() => printSandboxManifest({ loop: ctx.loop }, needs)).toThrow(
    'the web_fetch part needs the fetch image',
  );
});
