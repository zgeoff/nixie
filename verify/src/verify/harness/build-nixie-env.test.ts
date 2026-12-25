import { expect, test } from 'bun:test';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import { buildNixieEnv } from './build-nixie-env.ts';

test.each([
  [{ hasCode: false, hasDrawing: false }, {}],
  [{ hasCode: false, hasDrawing: true }, { NIXIE_RENDER_IMAGE: 'nixie-verify-draw:local' }],
  [{ hasCode: true, hasDrawing: false }, { NIXIE_CODE_IMAGE: TEST_IMAGE }],
  [
    { hasCode: true, hasDrawing: true },
    { NIXIE_CODE_IMAGE: TEST_IMAGE, NIXIE_RENDER_IMAGE: 'nixie-verify-draw:local' },
  ],
])('it sets the image of each switch that is on, with %j', (switches, images) => {
  const env = buildNixieEnv({
    folder: '/scratch',
    webDir: '/scratch/web',
    path: '/usr/bin',
    ...switches,
  });

  expect<Record<string, string>>(env).toStrictEqual({
    HOME: '/scratch',
    TMPDIR: '/scratch',
    PATH: '/usr/bin',
    NIXIE_DATA_PATH: '/scratch/data/nixie.db',
    NIXIE_ROOT_KEY_PATH: '/scratch/data/root.key',
    NIXIE_REQUEST_COPIES: 'off',
    NIXIE_REQUEST_COPIES_DIR: '/scratch/data/request-copies',
    NIXIE_WEB_DIR: '/scratch/web',
    NIXIE_MODEL_API: 'anthropic-messages',
    NIXIE_MODEL: 'claude-haiku-5-5',
    NIXIE_MODEL_EFFORT: 'medium',
    NIXIE_MODEL_KEY_PATH: '/scratch/data/model.key',
    NIXIE_MODEL_CONTEXT_WINDOW: '200000',
    NIXIE_MODEL_SEES_PICTURES: 'yes',
    NIXIE_IMPD_URL: 'http://127.0.0.1:9',
    NIXIE_IMPD_TOKEN_PATH: '/scratch/data/impd.token',
    NIXIE_MODEL_IMAGE: expect.stringMatching(/^guest@sha256:a{64}$/u),
    ...images,
  });
});
