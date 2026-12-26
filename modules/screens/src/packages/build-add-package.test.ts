import { expect, test } from 'bun:test';
import { buildPackageBundle } from '@heynixie/screen-page';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

interface TestPackage {
  readonly integrity?: string;
  readonly unpackedSize?: number;
  readonly version?: string;

  // what the registry sends as the tarball, in place of the one it lists
  readonly sent?: Uint8Array<ArrayBuffer>;
}

async function setupTest() {
  const ctx = await startScreensHost();

  const tarball = new TextEncoder().encode('the tarball');
  const sum = new Bun.CryptoHasher('sha512').update(tarball).digest('base64');

  return {
    ...ctx,
    sha512: `sha512-${sum}`,

    // Has the registry list ink 1.0.0, and the sandbox unpack these files from its tarball.
    publish: (files: Readonly<Record<string, string>>, changes: TestPackage = {}) => {
      const document = {
        name: 'ink',
        version: changes.version ?? '1.0.0',
        _npmUser: { name: 'a-publisher' },
        dist: {
          integrity: changes.integrity ?? `sha512-${sum}`,
          unpackedSize: changes.unpackedSize ?? 100,
          tarball: 'https://elsewhere.example/ink.tgz',
        },
      };

      ctx.outside.answers.set('https://registry.npmjs.org', () =>
        ctx.outside.requests.at(-1)?.endsWith('.tgz') === true
          ? new Response(changes.sent ?? tarball)
          : Response.json(document),
      );

      const bundle = buildPackageBundle(
        Object.entries(files).map(([path, text]) => ({
          path,
          bytes: new TextEncoder().encode(text),
        })),
      );

      ctx.renderer.unpack = () => ({ reply: { kind: 'unpacked' }, bundle });
    },
  };
}

test('it adds a package once its tarball matches the hash that the registry lists', async () => {
  const ctx = await setupTest();

  ctx.publish({ 'ink.js': 'var ink;', 'dist/ink.css': 'p {}' });

  const added = await ctx.conversation.act('screens.add-package', {
    name: 'ink',
    version: '1.0.0',
  });

  expect({ added, requests: ctx.outside.requests }).toMatchObject({
    added: {
      kind: 'done',
      value: {
        publisher: 'a-publisher',
        bytes: 12,
        sha512: ctx.sha512,
        paths: ['dist/ink.css', 'ink.js'],
        fileCount: 2,
      },
    },
    requests: [
      'https://registry.npmjs.org/ink/1.0.0',
      'https://registry.npmjs.org/ink/-/ink-1.0.0.tgz',
    ],
  });
});

test('it tells the rules that it contacts the registry alone', async () => {
  const ctx = await setupTest();

  ctx.publish({ 'ink.js': 'var ink;' });

  await ctx.conversation.run('screens.add-package', { name: 'ink', version: '1.0.0' });

  expect(ctx.judged.find((one) => one.operation === 'screens.add-package')).toStrictEqual({
    operation: 'screens.add-package',
    contacts: [{ origin: 'https://registry.npmjs.org', within: null }],
  });
});

test('it lets a widget that was written before the package came be published', async () => {
  const ctx = await setupTest();

  const widgetID = await ctx.addDraft({
    manifest: { packages: ['ink@1.0.0'] },
    html: '<script src="packages/ink@1.0.0/ink.js"></script>',
  });

  const early = await ctx.conversation.act('screens.publish-widget', { widgetID, revision: 1 });

  ctx.publish({ 'ink.js': 'var ink;' });

  await ctx.conversation.run('screens.add-package', { name: 'ink', version: '1.0.0' });

  const later = await ctx.conversation.act('screens.publish-widget', { widgetID, revision: 1 });

  expect([early.kind, later.kind]).toStrictEqual(['refused', 'done']);
});

test('it serves a file of a package that the widget declares, and of no other', async () => {
  const ctx = await setupTest();

  ctx.publish({ 'ink.js': 'var ink;' });

  await ctx.conversation.run('screens.add-package', { name: 'ink', version: '1.0.0' });

  const tab = await ctx.openTab('ses-desk');

  const widget = await ctx.addWidget({
    manifest: { packages: ['ink@1.0.0'] },
    html: '<script src="packages/ink@1.0.0/ink.js"></script>',
  });

  await ctx.fillScreen(tab.screenID, widget.instanceID);

  const scene = await tab.waitForScene(
    (one) => one.layout?.regions[0]?.page?.shownID !== undefined,
  );

  const folder = scene.layout?.regions[0]?.page?.path.replace('index.html', '') ?? '';

  const declared = await ctx.readFrame(`${folder}packages/ink@1.0.0/ink.js`);
  const other = await ctx.readFrame(`${folder}packages/ink@1.0.0/gone.js`);

  expect({
    declared: declared === null ? null : Buffer.from(declared.body).toString('utf8'),
    other,
  }).toStrictEqual({ declared: 'var ink;', other: null });
});

test('it draws the page of a widget with the files of its packages', async () => {
  const ctx = await setupTest();

  ctx.publish({ 'ink.js': 'var ink;' });

  await ctx.conversation.run('screens.add-package', { name: 'ink', version: '1.0.0' });

  const widget = await ctx.addWidget({ manifest: { packages: ['ink@1.0.0'] } });

  await ctx.conversation.run('screens.preview-widget', { widgetID: widget.widgetID });

  const address = '/rpc/pages/screens/widget/packages/ink@1.0.0/ink.js';

  expect(ctx.renderer.sent[0]?.pickText(address)).toBe('var ink;');
});

test('it refuses a package that nixie has', async () => {
  const ctx = await setupTest();

  ctx.publish({ 'ink.js': 'var ink;' });

  await ctx.conversation.run('screens.add-package', { name: 'ink', version: '1.0.0' });

  const again = await ctx.conversation.act('screens.add-package', {
    name: 'ink',
    version: '1.0.0',
  });

  expect(again).toMatchObject({ kind: 'refused', refusal: { kind: 'already-added' } });
});

test.each(['latest', '^1.0.0', '1', '1.0.0/../2.0.0', '1.0.0?x'])(
  'it refuses %s as a version, and asks the registry nothing',
  async (version) => {
    const ctx = await setupTest();
    const added = await ctx.conversation.act('screens.add-package', { name: 'ink', version });

    expect({ added, requests: ctx.outside.requests }).toMatchObject({
      added: { kind: 'refused', refusal: { kind: 'not-exact' } },
      requests: [],
    });
  },
);

test.each([
  ['a tarball with another hash', { integrity: `sha512-${'A'.repeat(86)}==` }, 'bad-package'],
  ['a package that the registry lists as too big', { unpackedSize: 6 * 1024 ** 2 }, 'too-big'],
  ['a document for another version', { version: '1.0.1' }, 'registry-unavailable'],
])('it refuses %s', async (_what, changes, kind) => {
  const ctx = await setupTest();

  ctx.publish({ 'ink.js': 'var ink;' }, changes);

  const added = await ctx.conversation.act('screens.add-package', {
    name: 'ink',
    version: '1.0.0',
  });

  expect(added).toMatchObject({ kind: 'refused', refusal: { kind } });
  expect(ctx.renderer.commands).toBeArrayOfSize(0);
});

test.each([
  ['a path that climbs out', { '../ink.js': 'x' }],
  ['a path with a slash at its start', { '/ink.js': 'x' }],
  ['a path with an empty part', { 'a//ink.js': 'x' }],
])('it takes no bundle with %s from the sandbox', async (_what, files) => {
  const ctx = await setupTest();

  ctx.publish(files);

  const added = await ctx.conversation.act('screens.add-package', {
    name: 'ink',
    version: '1.0.0',
  });

  expect(added).toMatchObject({ kind: 'refused', refusal: { kind: 'bad-package' } });
});

test.each([
  ['missing', 404],
  ['registry-unavailable', 302],
  ['registry-unavailable', 503],
])('it refuses as %s when the registry answers %d', async (kind, status) => {
  const ctx = await setupTest();

  ctx.outside.answers.set(
    'https://registry.npmjs.org',
    () => new Response(null, { status, headers: { location: 'https://elsewhere.example/' } }),
  );

  const added = await ctx.conversation.act('screens.add-package', {
    name: 'ink',
    version: '1.0.0',
  });

  expect({ added, asked: ctx.outside.requests.length }).toMatchObject({
    added: { kind: 'refused', refusal: { kind } },
    asked: 1,
  });
});

test('it says that the registry has no such package when it answers 404', async () => {
  const ctx = await setupTest();

  ctx.outside.answers.set('https://registry.npmjs.org', () => new Response(null, { status: 404 }));

  const added = await ctx.conversation.act('screens.add-package', {
    name: 'ink',
    version: '1.0.0',
  });

  expect(added).toMatchObject({
    kind: 'refused',
    sentence:
      'The registry has no such package, or no such version of it. Check the name and the version.',
  });
});

test('it refuses a tarball of more than 5 MiB as too big', async () => {
  const ctx = await setupTest();

  ctx.publish({}, { sent: new Uint8Array(5 * 1024 * 1024 + 1) });

  const added = await ctx.conversation.act('screens.add-package', {
    name: 'ink',
    version: '1.0.0',
  });

  expect(added).toMatchObject({ kind: 'refused', refusal: { kind: 'too-big' } });
});

test('it says in words of its own why the sandbox gave no files', async () => {
  const ctx = await setupTest();

  ctx.publish({});

  ctx.renderer.unpack = () => ({ reply: { kind: 'refused', reason: 'odd-entry' } });

  const added = await ctx.conversation.act('screens.add-package', {
    name: 'ink',
    version: '1.0.0',
  });

  expect(added).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'bad-package',
      reason: 'it holds a link, or another entry that is no file',
    },
  });
});

test('it takes no package in a nixie that has no renderer', async () => {
  const ctx = await startScreensHost({ hasRenderer: false });

  const added = await ctx.conversation.act('screens.add-package', {
    name: 'ink',
    version: '1.0.0',
  });

  expect(added).toMatchObject({ kind: 'refused', refusal: { kind: 'no-renderer' } });
});
