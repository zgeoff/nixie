import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { resolveProgram } from '@zgeoff/rig/e2e';
import { createTempDir } from '@zgeoff/testing/fs';
import { start } from '@zgeoff/testing/process';
import { buildFaultEnv } from '../src/test-utils/recover/build-fault-env.ts';
import { writeInstalledStore } from '../src/test-utils/write-installed-store.ts';

async function setupTest() {
  const folder = createTempDir('bad-address').path;
  const webDir = join(folder, 'web');

  await mkdir(webDir);
  await writeFile(join(webDir, 'index.html'), '<p>client page</p>');

  const program = await resolveProgram('nixie');
  const store = await writeInstalledStore(folder);

  return {
    startNixie: () =>
      start(program.command, {
        args: ['start'],
        cwd: program.cwd,
        env: (port) =>
          buildFaultEnv(process.env, {
            NIXIE_DATA_PATH: store.dataPath,
            NIXIE_ROOT_KEY_PATH: store.rootKeyPath,
            NIXIE_WEB_DIR: webDir,
            NIXIE_PORT: String(port),
            TMPDIR: folder,
          }),
        ready: { stdout: /"event":"nixie\.serving"/u },
      }),

    // The body of the answer to a request whose path and host go out exactly as given.
    readBody: (port: number, path: string, host: string): Promise<string> => {
      const answered = Promise.withResolvers<string>();
      const chunks: string[] = [];
      const socket = createConnection({ host: '127.0.0.1', port });

      socket.on('data', (chunk) => {
        chunks.push(chunk.toString());
      });

      socket.once('error', answered.reject);

      socket.once('close', () => {
        answered.resolve(chunks.join('').split('\r\n\r\n').slice(1).join('\r\n\r\n'));
      });

      socket.write(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);

      return answered.promise;
    },
  };
}

test('it answers the public health address with one status word or nothing when the host header is broken', async () => {
  const ctx = await setupTest();

  await using nixie = await ctx.startNixie();

  const body = await ctx.readBody(nixie.port, '/health/ready', '[marrowfat');

  expect(body).toMatch(/^(?:\{"status":"\w+"\})?$/u);
});

test('it writes no word of a request to its output when the host header is broken', async () => {
  const ctx = await setupTest();

  await using nixie = await ctx.startNixie();

  await ctx.readBody(nixie.port, '/health/ready', '[marrowfat');
  await nixie.stop();

  expect(nixie.output()).not.toContain('marrowfat');
});

test('it writes no word of a request to its output when the path of a file is too long', async () => {
  const ctx = await setupTest();

  await using nixie = await ctx.startNixie();

  await ctx.readBody(nixie.port, `/assets/${'marrowfat-'.repeat(500)}.js`, 'nixie.test');
  await nixie.stop();

  expect(nixie.output()).not.toContain('marrowfat');
});
