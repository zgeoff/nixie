import type { LinkFetch } from '@heynixie/contract';

export async function runPreviewModelCheck(
  env: Readonly<Record<string, string | undefined>>,
  send: LinkFetch,
  refuse: (
    reason: 'unexpected response' | 'parse error' | 'timeout' | 'code error',
    status: number,
  ) => void = (reason, status) => {
    throw new Error(
      `expected the gateway to refuse a provider override, got ${reason} (HTTP ${status})`,
    );
  },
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

  let body: unknown;

  try {
    body = await response.json();
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      refuse('timeout', response.status);

      return;
    }

    const reason = error instanceof SyntaxError ? 'parse error' : 'code error';

    refuse(reason, response.status);

    return;
  }

  const expected = {
    type: 'error',
    error: {
      type: 'invalid_request_error',
      message: 'The preview uses Anthropic for every request. Remove the provider field.',
    },
  };

  if (response.status !== 400 || !Bun.deepEquals(body, expected)) {
    refuse('unexpected response', response.status);
  }
}
