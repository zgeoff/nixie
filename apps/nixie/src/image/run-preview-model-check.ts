import type { LinkFetch } from '@heynixie/contract';

export async function runPreviewModelCheck(
  env: Readonly<Record<string, string | undefined>>,
  send: LinkFetch,
): Promise<void> {
  const baseURL = env['NIXIE_MODEL_BASE_URL'];

  if (baseURL !== 'http://127.0.0.1:8082/preview') {
    throw new Error('expected the local preview gateway');
  }

  // The gateway checks the model before refusing provider overrides, without contacting upstream.
  const response = await send(`${baseURL}/v1/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: env['NIXIE_MODEL'], provider: 'preview-check' }),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });

  const body: unknown = await response.json();

  const expected = {
    type: 'error',
    error: {
      type: 'invalid_request_error',
      message: 'The preview uses Anthropic for every request. Remove the provider field.',
    },
  };

  if (response.status !== 400 || !Bun.deepEquals(body, expected)) {
    throw new Error(
      `expected the gateway to refuse a provider override, got HTTP ${response.status}`,
    );
  }
}
