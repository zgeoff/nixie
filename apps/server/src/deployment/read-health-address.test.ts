import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readHealthAddress } from './read-health-address';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-health-address-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  return { path: join(directory, 'config.yaml') };
}

test.each([
  { hostname: '0.0.0.0', host: '127.0.0.1' },
  { hostname: '::', host: '127.0.0.1' },
  { hostname: '10.1.2.3', host: '10.1.2.3' },
])('it probes $host for a server on $hostname', async (row) => {
  const ctx = await setupTest();

  await writeFile(ctx.path, `server:\n  hostname: '${row.hostname}'\n  port: 9090\n`);

  const address = await readHealthAddress(ctx.path);

  expect(address).toStrictEqual({ host: row.host, port: 9090 });
});

test('it takes the server defaults when the file has no server section', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.path, 'imp:\n  url: http://127.0.0.1:7070\n');

  const address = await readHealthAddress(ctx.path);

  expect(address).toStrictEqual({ host: '127.0.0.1', port: 8080 });
});

test('it ignores a key it does not know, inside the server section and outside it', async () => {
  const ctx = await setupTest();

  await writeFile(
    ctx.path,
    'future: {}\nserver:\n  port: 9191\n  newer_key: 1\nmodels: not-checked-here\n',
  );

  const address = await readHealthAddress(ctx.path);

  expect(address).toStrictEqual({ host: '127.0.0.1', port: 9191 });
});

test('it refuses a file that is not YAML', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.path, 'server: [unclosed');

  await expect(readHealthAddress(ctx.path)).rejects.toThrow(/it is not YAML/u);
});

test('it refuses a server port that is out of range', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.path, 'server:\n  port: 70000\n');

  await expect(readHealthAddress(ctx.path)).rejects.toThrow(/server\.port/u);
});

test('it refuses a server section that is null, as the full loader does', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.path, 'server: null\n');

  await expect(readHealthAddress(ctx.path)).rejects.toThrow(/server/u);
});
