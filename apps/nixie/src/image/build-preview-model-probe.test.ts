import { expect, test } from 'bun:test';
import { buildPreviewModelProbe } from './build-preview-model-probe.ts';

test.each([
  { status: 400, exitCode: 0 },
  { status: 502, exitCode: 1 },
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
  }).toStrictEqual({ exitCode: scenario.exitCode, stdout: '', stderr: '' });
});
