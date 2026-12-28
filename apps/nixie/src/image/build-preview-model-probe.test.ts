import { expect, test } from 'bun:test';
import { buildPreviewModelProbe } from './build-preview-model-probe.ts';

test.each([
  { status: 400, exitCode: 0, stdout: '' },
  { status: 502, exitCode: 1, stdout: 'parse error (HTTP 502)\n' },
])('it runs the serialized probe in isolation for HTTP $status', (scenario) => {
  const probe = buildPreviewModelProbe();

  const script = `
    globalThis.fetch = async (url, init) => {
      if (url !== 'http://127.0.0.1:8082/preview/v1/messages' ||
          init.method !== 'POST' || init.redirect !== 'error' ||
          !Bun.deepEquals(JSON.parse(init.body), { model: 'fern', provider: 'preview-check' })) {
        throw new Error('unexpected request');
      }
      if (${scenario.status} !== 400) return new Response('private reply', { status: ${scenario.status} });
      return Response.json({
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message: 'The preview uses Anthropic for every request. Remove the provider field.',
        },
      }, { status: 400 });
    };
    ${probe}
  `;

  const result = Bun.spawnSync([process.execPath, '-e', script], {
    env: { NIXIE_MODEL_BASE_URL: 'http://127.0.0.1:8082/preview', NIXIE_MODEL: 'fern' },
    stderr: 'pipe',
  });

  expect({
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  }).toStrictEqual({ exitCode: scenario.exitCode, stdout: scenario.stdout, stderr: '' });
});

test.each([
  {
    answer: "return Response.json({ message: 'private reply' }, { status: 403 });",
    diagnostic: 'unexpected response (HTTP 403)',
  },
  {
    answer: "throw new DOMException('private URL', 'TimeoutError');",
    diagnostic: 'timeout',
  },
  {
    answer: String.raw`throw new Error('https://private.invalid/\n::warning::private');`,
    diagnostic: 'code error',
  },
])('it emits only $diagnostic from the isolated probe', (scenario) => {
  const script = `globalThis.fetch = async () => { ${scenario.answer} }; ${buildPreviewModelProbe()}`;

  const result = Bun.spawnSync([process.execPath, '-e', script], {
    env: { NIXIE_MODEL_BASE_URL: 'http://127.0.0.1:8082/preview', NIXIE_MODEL: 'fern' },
    stderr: 'pipe',
  });

  expect({
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  }).toStrictEqual({ exitCode: 1, stdout: `${scenario.diagnostic}\n`, stderr: '' });
});
