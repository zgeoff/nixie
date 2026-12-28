import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerTestCleanup } from '@zgeoff/testing';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'preview-check-'));

  registerTestCleanup(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return { folder };
}

test('it hides command stderr when Compose cannot find the preview', () => {
  const ctx = setupTest();

  writeFileSync(join(ctx.folder, 'docker'), '#!/bin/sh\necho "::error::private" >&2\nexit 1\n', {
    mode: 0o755,
  });

  const result = Bun.spawnSync([process.execPath, join(import.meta.dir, 'run-preview-check.ts')], {
    env: { PATH: ctx.folder },
    stderr: 'pipe',
  });

  expect({
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  }).toStrictEqual({ exitCode: 1, stdout: '::error::preview check failed\n', stderr: '' });
});

test('it reports health and probe status without the URL or Compose output', () => {
  const ctx = setupTest();
  const preload = join(ctx.folder, 'preview.ts');

  writeFileSync(
    join(ctx.folder, 'docker'),
    `#!/bin/sh
echo "::warning::private" >&2
case "$*" in
  *"port proxy"*) echo "127.0.0.1:8080" ;;
  *"enrol-code"*) echo "enrolment code K7Q2M-X9P4R, works once" ;;
  *) echo "parse error (HTTP 502)"; exit 1 ;;
esac
`,
    { mode: 0o755 },
  );

  writeFileSync(
    preload,
    `globalThis.fetch = async (input, init) => {
      const path = new URL(input.url ?? input).pathname;
      if (path === '/' && init.headers.cookie) return new Response();
      if (path === '/health/ready') return new Response('private', { status: 503 });
      if (path === '/') return new Response(
        '<div id="root"></div><script type="module" src="/assets/private%0A::warning::x"></script>' +
        '<link rel="stylesheet" href="/assets/client.css">',
        { headers: { 'set-cookie': 'nixie_session=fern; Path=/', 'cache-control': 'no-store' } },
      );
      if (path.endsWith('.css')) return new Response('body {}', { headers: { 'content-type': 'text/css' } });
      if (path.endsWith('/enrol')) return Response.json({ json: { token: 'fern' } });
      const operations = ['devices.list', 'rules.list', 'kernel.activity', 'tasks.list', 'conversation.read'];
      return Response.json({ json: { operations: operations.map(operation => ({ operation })) } });
    };`,
  );

  const result = Bun.spawnSync(
    [process.execPath, '--preload', preload, join(import.meta.dir, 'run-preview-check.ts')],
    { env: { PATH: ctx.folder }, stderr: 'pipe' },
  );

  expect({
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  }).toStrictEqual({
    exitCode: 1,
    stdout: [
      '::error::the preview readiness check failed (HTTP 503)',
      '::error::missing or invalid client asset',
      '::error::the preview model gateway did not confirm the provider override refusal (parse error (HTTP 502))',
      '',
    ].join('\n'),
    stderr: '',
  });
});
