import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { readV1TaskSource } from './read-v1-task-source';
import { buildMockV1TaskSource } from './test-utils/build-mock-v1-task-source';
import { buildV1TaskContents } from './test-utils/build-v1-task-contents';

test.each([
  ['an account that works', '', true],
  ['an account to sign in to again', "status = 'needs_consent'", true],
  ['an account that you turned off', 'turned_off_at = 5000', false],
  ['an account that you forgot', "status = 'forgotten'", false],
  ['an account that v1 no longer holds', "binding = 'disabled'", false],
  ['an account whose sign-in never finished', 'token_fingerprint = NULL', false],
  ['an account of another service', "connector_id = 'forge'", false],
])('it reads whether a task can be held to %s', (_case, change, isOn) => {
  const contents = buildV1TaskContents(
    buildMockV1TaskSource({
      connections: [{ short_id: 'k7', connection_id: 'conn-work', is_on: true }],
    }),
  );

  const v1 = createV1TestSource({
    records: [],
    extraSQL: [
      ...contents.extraSQL,
      `UPDATE connections SET ${change === '' ? 'short_id = short_id' : change}`,
    ],
  });

  onTestFinished(() => {
    v1.close();
  });

  expect(readV1TaskSource(v1.source).connections).toStrictEqual([
    { short_id: 'k7', connection_id: 'conn-work', is_on: isOn },
  ]);
});
