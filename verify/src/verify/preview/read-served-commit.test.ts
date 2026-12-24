import { expect, test } from 'bun:test';
import { readServedCommit } from './read-served-commit.ts';

test('#readServedCommit returns the commit that the preview names', async () => {
  const commit = await readServedCommit({
    request: () =>
      Promise.resolve({
        status: 200,
        headers: {},
        body: '3f9c2b7a1e5d48f06a9b3c2d1e0f4a5b6c7d8e9f\n',
        json: null,
      }),
  });

  expect(commit).toBe('3f9c2b7a1e5d48f06a9b3c2d1e0f4a5b6c7d8e9f');
});

test.each([
  { name: 'names no commit', status: 404, body: 'not built from a detached checkout\n' },
  { name: 'answers with its page', status: 200, body: '<!doctype html>' },
])('#readServedCommit refuses with an environment error when the preview $name', async (row) => {
  const read = readServedCommit({
    request: () => Promise.resolve({ status: row.status, headers: {}, body: row.body, json: null }),
  });

  await expect(read).rejects.toMatchObject({
    code: 'environment',
    message: `the preview named no commit: /preview/commit answered ${String(row.status)}`,
  });
});

test('#readServedCommit keeps the address of a preview that does not answer out of its error', async () => {
  const read = readServedCommit({
    request: () => Promise.reject(new Error('GET https://fern.example/preview/commit failed')),
  });

  await expect(read).rejects.toMatchObject({
    code: 'environment',
    message: 'the preview did not answer /preview/commit',
  });
});
