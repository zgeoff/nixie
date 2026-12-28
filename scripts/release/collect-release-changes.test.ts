import { expect, test } from 'bun:test';
import { collectReleaseChanges } from './collect-release-changes.ts';

function setupTest() {
  return {
    build: (revisions: readonly string[], settings: readonly string[]) => ({
      revisions: `${revisions.join('\n')}\n`,
      configSchema: JSON.stringify({
        properties: Object.fromEntries(settings.map((key) => [key, { type: 'string' }])),
      }),
    }),
  };
}

test('it lists each migration and setting that came, and each setting that went', () => {
  const ctx = setupTest();

  const last = ctx.build(
    ['garden 0 create-beds aa11', 'shed 0 create-tools bb22'],
    ['port', 'hue'],
  );

  const now = ctx.build(
    ['garden 0 create-beds aa11', 'garden 1 add-notes cc33', 'shed 0 create-tools bb22'],
    ['port', 'origin'],
  );

  expect(collectReleaseChanges(now, { ...last, tag: 'v1.2.2' })).toStrictEqual({
    since: 'v1.2.2',
    migrations: [{ owner: 'garden', name: 'add-notes' }],
    addedSettings: ['origin'],
    removedSettings: ['hue'],
  });
});

test('it keeps the previous tag when nothing changed', () => {
  const ctx = setupTest();
  const now = ctx.build(['garden 0 create-beds aa11'], ['port']);

  expect(collectReleaseChanges(now, { ...now, tag: 'v1.2.2' })).toStrictEqual({
    since: 'v1.2.2',
    migrations: [],
    addedSettings: [],
    removedSettings: [],
  });
});
