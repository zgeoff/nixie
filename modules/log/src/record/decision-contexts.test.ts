import { expect, test } from 'bun:test';
import { decisionContexts } from './decision-contexts';

function setupTest() {
  // the coding test preload lists a context before each test, so a server that lists none starts
  // with none
  decisionContexts.set([]);
}

test('#has finds a core context and a listed context, and not an unlisted one', () => {
  setupTest();

  decisionContexts.set(['garden']);

  expect(['task', 'garden', 'orchard'].map((name) => decisionContexts.has(name))).toStrictEqual([
    true,
    true,
    false,
  ]);
});
