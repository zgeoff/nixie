import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCLI } from '../cli/run-cli';
import { writeBootFiles } from '../test-utils/write-boot-files';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-deployment-commands-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  return {
    directory,
    io: {
      log: mock(),
      print: mock(),
      waitForSignal: () => Promise.withResolvers<string>().promise,
    },
  };
}

test('it prints each sandbox image with the name nixie gives it in impd', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  const exitCode = await runCLI(['sandbox-manifest', '--manifest', files.manifestPath], ctx.io);

  expect(exitCode).toBe(0);

  expect(ctx.io.print.mock.calls).toStrictEqual([
    [
      JSON.stringify({
        conversation: {
          name: 'nixie-conversation-cccccccccccc',
          ref: `ghcr.io/example/nixie-conversation@sha256:${'c'.repeat(64)}`,
        },
        fetch: {
          name: 'nixie-fetch-ffffffffffff',
          ref: `ghcr.io/example/nixie-fetch@sha256:${'f'.repeat(64)}`,
        },
        code: {
          name: 'nixie-code-dddddddddddd',
          ref: `ghcr.io/example/nixie-code@sha256:${'d'.repeat(64)}`,
        },
        codex: {
          name: 'nixie-codex-eeeeeeeeeeee',
          ref: `ghcr.io/example/nixie-codex@sha256:${'e'.repeat(64)}`,
        },
        computer: {
          name: 'nixie-computer-aaaaaaaaaaaa',
          ref: `ghcr.io/example/nixie-computer@sha256:${'a'.repeat(64)}`,
        },
        render: {
          name: 'nixie-render-bbbbbbbbbbbb',
          ref: `ghcr.io/example/nixie-render@sha256:${'b'.repeat(64)}`,
        },
        loop: {
          name: 'nixie-loop-999999999999',
          ref: `ghcr.io/example/nixie-loop@sha256:${'9'.repeat(64)}`,
        },
      }),
    ],
  ]);
});

test('it exits 1 from sandbox-manifest on a manifest the server refuses', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  await writeFile(files.manifestPath, JSON.stringify({ fetch: 'ghcr.io/example/nixie-fetch:1' }));

  const exitCode = await runCLI(['sandbox-manifest', '--manifest', files.manifestPath], ctx.io);

  expect(exitCode).toBe(1);
  expect(ctx.io.print).not.toHaveBeenCalled();

  expect(ctx.io.log).toHaveBeenCalledExactlyOnceWith(
    'command.failed',
    expect.objectContaining({ command: 'sandbox-manifest' }),
  );
});

test('it prints only the needed images from sandbox-manifest --needed', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  const exitCode = await runCLI(
    [
      'sandbox-manifest',
      '--needed',
      '--manifest',
      files.manifestPath,
      '--config',
      files.configPath,
    ],
    ctx.io,
  );

  expect(exitCode).toBe(0);

  expect(ctx.io.print.mock.calls).toStrictEqual([
    [
      JSON.stringify({
        conversation: {
          name: 'nixie-conversation-cccccccccccc',
          ref: `ghcr.io/example/nixie-conversation@sha256:${'c'.repeat(64)}`,
        },
        fetch: {
          name: 'nixie-fetch-ffffffffffff',
          ref: `ghcr.io/example/nixie-fetch@sha256:${'f'.repeat(64)}`,
        },
        code: {
          name: 'nixie-code-dddddddddddd',
          ref: `ghcr.io/example/nixie-code@sha256:${'d'.repeat(64)}`,
        },
        computer: {
          name: 'nixie-computer-aaaaaaaaaaaa',
          ref: `ghcr.io/example/nixie-computer@sha256:${'a'.repeat(64)}`,
        },
        render: {
          name: 'nixie-render-bbbbbbbbbbbb',
          ref: `ghcr.io/example/nixie-render@sha256:${'b'.repeat(64)}`,
        },
        loop: {
          name: 'nixie-loop-999999999999',
          ref: `ghcr.io/example/nixie-loop@sha256:${'9'.repeat(64)}`,
        },
      }),
    ],
  ]);
});

test('it exits 1 from sandbox-manifest --needed on a manifest that lacks the fetch image', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  await writeFile(
    files.manifestPath,
    JSON.stringify({ conversation: `ghcr.io/example/nixie-conversation@sha256:${'c'.repeat(64)}` }),
  );

  const exitCode = await runCLI(
    [
      'sandbox-manifest',
      '--needed',
      '--manifest',
      files.manifestPath,
      '--config',
      files.configPath,
    ],
    ctx.io,
  );

  expect(exitCode).toBe(1);
  expect(ctx.io.print).not.toHaveBeenCalled();

  expect(ctx.io.log).toHaveBeenCalledExactlyOnceWith('command.failed', {
    command: 'sandbox-manifest',
    error: 'Error',
    message:
      'nixie refuses to start: the profile scripted on the loop harness needs the loop image; the web_fetch part needs the fetch image; the computer part needs the computer image; the code_run part needs the code image, and the sandbox manifest holds conversation',
  });
});

test('it prints every image from sandbox-manifest on a manifest that lacks the fetch image', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  await writeFile(
    files.manifestPath,
    JSON.stringify({ conversation: `ghcr.io/example/nixie-conversation@sha256:${'c'.repeat(64)}` }),
  );

  const exitCode = await runCLI(['sandbox-manifest', '--manifest', files.manifestPath], ctx.io);

  expect(exitCode).toBe(0);
});

test('it prints the readiness report and exits 1 from health when the server answers degraded', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  const answerRequest = mock((request: Request) =>
    new URL(request.url).pathname === '/health/live'
      ? Response.json({ status: 'ready', parts: { process: { isReady: true, reason: null } } })
      : Response.json({
          status: 'degraded',
          parts: { database: { isReady: true, reason: null } },
          dependencies: { imp_host: { isReady: false, reason: 'impd refused' } },
        }),
  );

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: answerRequest,
  });

  onTestFinished(() => server.stop(true));

  const config = await readFile(files.configPath, 'utf8');

  await writeFile(files.configPath, config.replace('  port: 0\n', `  port: ${server.port}\n`));

  const exitCode = await runCLI(['health', '--config', files.configPath], ctx.io);

  expect(exitCode).toBe(1);

  expect(ctx.io.print.mock.calls).toStrictEqual([
    [
      '{"status":"degraded","parts":{"database":{"isReady":true,"reason":null}},"dependencies":{"imp_host":{"isReady":false,"reason":"impd refused"}}}',
    ],
  ]);
});

test('it prints the liveness report and exits 0 from health --live when the server is live', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  const answerRequest = mock((request: Request) =>
    new URL(request.url).pathname === '/health/live'
      ? Response.json({ status: 'ready', parts: { process: { isReady: true, reason: null } } })
      : Response.json({
          status: 'degraded',
          parts: { database: { isReady: true, reason: null } },
          dependencies: { imp_host: { isReady: false, reason: 'impd refused' } },
        }),
  );

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: answerRequest,
  });

  onTestFinished(() => server.stop(true));

  const config = await readFile(files.configPath, 'utf8');

  await writeFile(files.configPath, config.replace('  port: 0\n', `  port: ${server.port}\n`));

  const exitCode = await runCLI(['health', '--live', '--config', files.configPath], ctx.io);

  expect(exitCode).toBe(0);

  expect(ctx.io.print.mock.calls).toStrictEqual([
    ['{"status":"ready","parts":{"process":{"isReady":true,"reason":null}}}'],
  ]);
});

test('it exits 1 from health when the server answers ready with a part report that lacks its reason', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  const answerRequest = mock(() =>
    Response.json({ status: 'ready', parts: { database: { isReady: true } } }),
  );

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: answerRequest,
  });

  onTestFinished(() => server.stop(true));

  const config = await readFile(files.configPath, 'utf8');

  await writeFile(files.configPath, config.replace('  port: 0\n', `  port: ${server.port}\n`));

  const exitCode = await runCLI(['health', '--config', files.configPath], ctx.io);

  expect(exitCode).toBe(1);

  expect(ctx.io.log).toHaveBeenCalledExactlyOnceWith(
    'command.failed',
    expect.objectContaining({ command: 'health' }),
  );
});
