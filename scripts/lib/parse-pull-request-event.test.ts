import { expect, test } from 'bun:test';
import { parsePullRequestEvent } from './parse-pull-request-event.ts';

test('it reads the base branch and the title of a pull request event', () => {
  const event = JSON.stringify({
    action: 'opened',
    pull_request: { title: 'feat(api)!: drop a key', base: { ref: 'main' }, number: 7 },
  });

  expect(parsePullRequestEvent(event)).toStrictEqual({
    base: 'main',
    title: 'feat(api)!: drop a key',
  });
});

test('it refuses an event that holds no pull request', () => {
  expect(() => parsePullRequestEvent(JSON.stringify({ ref: 'refs/heads/main' }))).toThrow();
});
