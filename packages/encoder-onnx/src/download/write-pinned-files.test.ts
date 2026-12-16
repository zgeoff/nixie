import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writePinnedFiles } from './write-pinned-files.ts';

function setupTest(routes: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-pinned-'));
  const fetched: string[] = [];

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      const path = new URL(request.url).pathname;

      const body = routes[path];

      fetched.push(path);

      return body === undefined ? new Response('missing', { status: 404 }) : new Response(body);
    },
  });

  onTestFinished(async () => {
    await server.stop(true);

    rmSync(folder, { recursive: true, force: true });
  });

  // The SHA-256 of what the server answers at a path.
  const shaOf = (path: string) =>
    new Bun.CryptoHasher('sha256').update(routes[path] ?? '').digest('hex');

  return { outDir: join(folder, 'out'), url: server.url.href, fetched, shaOf };
}

test('it writes each listed file once its SHA-256 matches the list', async () => {
  const ctx = setupTest({ '/graph.onnx': 'a model graph', '/tokenizer.json': '{"model":{}}' });

  const list = [
    '# a comment line',
    `onnx/graph.onnx ${ctx.url}graph.onnx ${ctx.shaOf('/graph.onnx')}`,
    '',
    `tokenizer.json ${ctx.url}tokenizer.json ${ctx.shaOf('/tokenizer.json')}`,
  ].join('\n');

  const written = await writePinnedFiles(list, ctx.outDir);

  expect({
    written,
    graph: readFileSync(join(ctx.outDir, 'onnx/graph.onnx'), 'utf8'),
    tokenizer: readFileSync(join(ctx.outDir, 'tokenizer.json'), 'utf8'),
  }).toStrictEqual({
    written: [join(ctx.outDir, 'onnx/graph.onnx'), join(ctx.outDir, 'tokenizer.json')],
    graph: 'a model graph',
    tokenizer: '{"model":{}}',
  });
});

test('it refuses a file whose SHA-256 differs from the list, and leaves nothing under its name', async () => {
  const ctx = setupTest({ '/graph.onnx': 'a model graph someone swapped' });

  const pinned = new Bun.CryptoHasher('sha256').update('a model graph').digest('hex');

  const failure = await writePinnedFiles(
    `graph.onnx ${ctx.url}graph.onnx ${pinned}`,
    ctx.outDir,
  ).catch((error: unknown) => error);

  expect(failure).toMatchObject({
    message: `graph.onnx has SHA-256 ${ctx.shaOf('/graph.onnx')}, not the pinned ${pinned}`,
  });

  expect(existsSync(join(ctx.outDir, 'graph.onnx'))).toBe(false);
});

test('it downloads a file already in place with the pinned SHA-256 never again', async () => {
  const ctx = setupTest({ '/graph.onnx': 'a model graph' });
  const list = `graph.onnx ${ctx.url}graph.onnx ${ctx.shaOf('/graph.onnx')}`;

  await writePinnedFiles(list, ctx.outDir);
  await writePinnedFiles(list, ctx.outDir);

  expect(ctx.fetched).toStrictEqual(['/graph.onnx']);
});

test('it refuses a download that answers with an error status', async () => {
  const ctx = setupTest({});

  const failure = await writePinnedFiles(
    `graph.onnx ${ctx.url}graph.onnx ${'0'.repeat(64)}`,
    ctx.outDir,
  ).catch((error: unknown) => error);

  expect(failure).toMatchObject({ message: `${ctx.url}graph.onnx answered HTTP 404` });
});

test.each([
  ['a path that climbs out of the folder', `../graph.onnx http://127.0.0.1/g ${'0'.repeat(64)}`],
  ['an absolute path', `/etc/graph.onnx http://127.0.0.1/g ${'0'.repeat(64)}`],
  ['a short checksum', 'graph.onnx http://127.0.0.1/g abc'],
  ['an extra field', `graph.onnx http://127.0.0.1/g ${'0'.repeat(64)} extra`],
])('it refuses a list line with %s', async (_name, line) => {
  const ctx = setupTest({});

  const failure = await writePinnedFiles(line, ctx.outDir).catch((error: unknown) => error);

  expect(failure).toMatchObject({
    message: `the pinned file list holds a line that is not "path url sha256": ${line}`,
  });
});
