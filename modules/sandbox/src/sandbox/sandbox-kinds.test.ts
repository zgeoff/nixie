import { expect, test } from 'bun:test';
import { sandboxKinds } from './sandbox-kinds';

function setupTest() {
  // the coding test preload lists a kind before each test, so a server that lists none starts with
  // none
  sandboxKinds.set({});
}

test('#get returns the rule of a core kind', () => {
  setupTest();

  expect(sandboxKinds.get('fetch')).toStrictEqual({
    egress: 'public',
    hasModelGrant: false,
    toolRoute: false,
  });
});

test('#get returns the rule of a kind that a feature lists', () => {
  setupTest();

  sandboxKinds.set({ garden: { egress: 'allow', hasModelGrant: false, toolRoute: false } });

  expect(sandboxKinds.get('garden')).toStrictEqual({
    egress: 'allow',
    hasModelGrant: false,
    toolRoute: false,
  });
});

test('#get refuses a kind that no list holds', () => {
  setupTest();

  expect(() => sandboxKinds.get('garden')).toThrow('no sandbox kind garden is listed');
});

test('#has finds a core kind and a listed kind, and not an unlisted one', () => {
  setupTest();

  sandboxKinds.set({ garden: { egress: 'none', hasModelGrant: false, toolRoute: false } });

  expect(['fetch', 'garden', 'orchard'].map((kind) => sandboxKinds.has(kind))).toStrictEqual([
    true,
    true,
    false,
  ]);
});
