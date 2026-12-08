import { expect, test } from 'bun:test';
import { collectPackageDependents } from './collect-package-dependents.ts';

async function setupTest() {
  const repoRoot = new URL('../../', import.meta.url).pathname;

  const paths = [...new Bun.Glob('*/*/package.json').scanSync({ cwd: repoRoot })].filter(
    (path) => !path.startsWith('node_modules/'),
  );

  const files = await Promise.all(
    paths.toSorted().map(async (path) => ({
      path,
      text: await Bun.file(`${repoRoot}${path}`).text(),
    })),
  );

  return { files };
}

test('it names each package that lists the dependency, in any field', () => {
  const files = [
    { path: 'a/package.json', text: '{"devDependencies":{"@orchard/pear":"1.0.0"}}' },
    { path: 'b/package.json', text: '{"dependencies":{"@orchard/plum":"1.0.0"}}' },
    { path: 'c/package.json', text: '{"name":"c"}' },
  ];

  expect(collectPackageDependents('@orchard/pear', files)).toStrictEqual(['a/package.json']);
});

// atc 9 speaks oRPC 1.x. Remove this test with the @orpc/server-v1 alias once nixie takes atc 10.0.0.
test('it finds only adapters/coding-atc listing the oRPC 1.x server alias, research spikes included', async () => {
  const ctx = await setupTest();

  const files = ctx.files;

  expect(files.some((file) => file.path.startsWith('research/'))).toBe(true);

  expect(collectPackageDependents('@orpc/server-v1', files)).toStrictEqual([
    'adapters/coding-atc/package.json',
  ]);
});
