import { afterEach, mock, onTestFinished } from 'bun:test';
import dns from 'node:dns/promises';
import { makeGuardedFetch } from './make-guarded-fetch.ts';
import { makeGuardedLookup } from './make-guarded-lookup.ts';

const refused: string[] = [];

globalThis.fetch = makeGuardedFetch(globalThis.fetch, (request) => {
  refused.push(request);
});

// nixie sends its requests on sockets of its own, which the guard above never sees, to the addresses
// that these find.
const found = { ...dns };

const guarded = {
  lookup: makeGuardedLookup(found.lookup),
  resolve6: makeGuardedLookup(found.resolve6),
};

await mock.module('node:dns/promises', () => ({
  ...found,
  ...guarded,
  default: { ...found, ...guarded },
}));

// Code under test may catch the refusal and carry on, so the test fails here as well. Bun skips a
// test's own onTestFinished callbacks when a preload's afterEach throws, so the last one throws.
afterEach(() => {
  onTestFinished(() => {
    const requests = refused.splice(0);

    if (requests.length > 0) {
      throw new Error(
        `the test sent a request to an outside host:\n${requests.map((request) => `  ${request}`).join('\n')}`,
      );
    }
  });
});
