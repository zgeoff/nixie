import { expect, test } from 'bun:test';
import { runPreviewModelCheck } from './run-preview-model-check.ts';

test.each([200, 400, 404])(
  'it rejects an unrelated gateway reply with status %i',
  async (status) => {
    const env = { NIXIE_MODEL_BASE_URL: 'http://127.0.0.1:8082/preview', NIXIE_MODEL: 'fern' };

    const send = () =>
      Promise.resolve(
        Response.json(
          { error: { type: 'invalid_request_error', message: 'wrong model' } },
          { status },
        ),
      );

    await expect(runPreviewModelCheck(env, send)).rejects.toThrow('expected the gateway');
  },
);
