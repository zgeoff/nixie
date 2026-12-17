import { afterEach } from 'bun:test';
import { makeGuardedFetch } from './make-guarded-fetch.ts';

const refused: string[] = [];

globalThis.fetch = makeGuardedFetch(globalThis.fetch, (request) => {
  refused.push(request);
});

// Code under test may catch the refusal and carry on, so the test fails here as well.
afterEach(() => {
  const requests = refused.splice(0);

  if (requests.length > 0) {
    throw new Error(
      `the test sent a request to an outside host:\n${requests.map((request) => `  ${request}`).join('\n')}`,
    );
  }
});
