import { expect, test } from 'bun:test';
import { readServedCommit } from './read-served-commit';

test('#readServedCommit returns the commit of the newest successful deploy', async () => {
  const commit = await readServedCommit(() => Promise.resolve({ deployedCommit: '4f2a9c1e' }));

  expect(commit).toBe('4f2a9c1e');
});

test('#readServedCommit refuses with an environment error before the first deploy succeeds', async () => {
  const read = readServedCommit(() => Promise.resolve({ deployedCommit: null }));

  await expect(read).rejects.toMatchObject({
    code: 'environment',
    message: 'the preview has no successful deploy yet',
  });
});
