import { expect, test } from 'bun:test';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import { buildNixieEnv } from './build-nixie-env.ts';
import type { NixieEnvOptions } from './build-nixie-env.ts';

type Asked = Pick<NixieEnvOptions, 'hasCode' | 'hasDrawing' | 'computer'>;

test.each<[Asked, Record<string, unknown>]>([
  [{ hasCode: false, hasDrawing: false, computer: null }, {}],
  [
    { hasCode: false, hasDrawing: true, computer: null },
    { NIXIE_RENDER_IMAGE: expect.stringMatching(/^nixie-verify-draw:[\da-f]+$/u) },
  ],
  [{ hasCode: true, hasDrawing: false, computer: null }, { NIXIE_CODE_IMAGE: TEST_IMAGE }],
  [
    {
      hasCode: true,
      hasDrawing: true,
      computer: { image: 'computer:local', site: { port: 4321, securePort: 4322 } },
    },
    {
      NIXIE_CODE_IMAGE: TEST_IMAGE,
      NIXIE_RENDER_IMAGE: expect.stringMatching(/^nixie-verify-draw:[\da-f]+$/u),
      NIXIE_COMPUTER_IMAGE: expect.stringMatching(/^computer@sha256:b{64}$/u),
      NIXIE_TEST_COMPUTER_IMAGE: 'computer:local',
      NIXIE_TEST_SITE_PORT: '4321',
      NIXIE_TEST_SITE_SECURE_PORT: '4322',
    },
  ],
])('it sets the image of each part that is on, with %j', (asked, images) => {
  const env = buildNixieEnv({
    folder: '/scratch',
    webDir: '/scratch/web',
    path: '/usr/bin',
    ...asked,
  });

  expect<Record<string, unknown>>(env).toStrictEqual({
    HOME: '/scratch',
    TMPDIR: '/scratch',
    PATH: '/usr/bin',
    NIXIE_DATA_PATH: '/scratch/data/nixie.db',
    NIXIE_FILES_DIR: '/scratch/data/files',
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
