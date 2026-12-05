import { expect, test } from 'bun:test';
import { collectStarterNames } from './collect-starter-names.ts';

// Each source is built from parts, so this file holds no call that it would itself count.
function setupTest() {
  const start = ['st', 'art'].join('');

  return {
    serve: ['Bun', 'serve'].join('.'),
    spawn: ['Bun', 'spawn'].join('.'),
    stubModel: `${start}StubModel`,
    toolEndpoint: `${start}ToolEndpoint`,
    testImpd: `${start}TestImpd`,
  };
}

test('it names a helper that starts a server by its file name', () => {
  const ctx = setupTest();

  const names = collectStarterNames([
    { path: 'libs/a/src/test-utils/start-stub-model.ts', source: `${ctx.serve}({ fetch });` },
    { path: 'libs/a/src/test-utils/build-stub-model.ts', source: 'export const x = 1;' },
  ]);

  expect(names).toContain(ctx.stubModel);
  expect(names).not.toContain('buildStubModel');
});

test('it names a helper that calls a starter, however deep', () => {
  const ctx = setupTest();

  const names = collectStarterNames([
    { path: 'libs/a/src/test-utils/start-outer.ts', source: 'await startMiddle();' },
    { path: 'libs/a/src/test-utils/start-middle.ts', source: 'await startInner();' },
    { path: 'libs/a/src/test-utils/start-inner.ts', source: `${ctx.spawn}(['true']);` },
  ]);

  expect(names).toContain('startOuter');
  expect(names).toContain('startMiddle');
  expect(names).toContain('startInner');
});

test('it keeps the starters that no helper file of the repo wraps', () => {
  const ctx = setupTest();

  expect(collectStarterNames([])).toContain(ctx.toolEndpoint);
  expect(collectStarterNames([])).toContain(ctx.testImpd);
});
