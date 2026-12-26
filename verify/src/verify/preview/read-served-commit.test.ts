import { expect, test } from 'bun:test';
import { readServedCommit } from './read-served-commit.ts';

test('it returns the commit that the preview names', async () => {
  const commit = await readServedCommit({
    request: () =>
      Promise.resolve({
        status: 200,
        headers: {},
        body: '',
        json: {
          isNixieRunning: true,
          commit: '3f9c2b7a1e5d48f06a9b3c2d1e0f4a5b6c7d8e9f',
          model: 'real',
        },
      }),
  });

  expect(commit).toBe('3f9c2b7a1e5d48f06a9b3c2d1e0f4a5b6c7d8e9f');
});

test('it keeps what the preview answered out of its error, because it can name the address', async () => {
  const read = readServedCommit({
    request: () =>
      Promise.resolve({
        status: 502,
        headers: {},
        body: '',
        json: { error: 'no answer from https://fern.example' },
      }),
  });

  await expect(read).rejects.toMatchObject({
    code: 'environment',
    message: 'the preview named no commit',
  });
});
