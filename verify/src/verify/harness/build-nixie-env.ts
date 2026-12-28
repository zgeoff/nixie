import { join } from 'node:path';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import { DRAWING_IMAGE } from './constants.ts';
import type { StartSwitches } from './pick-start-switches.ts';
import type { Shop } from './start-shop.ts';

export interface NixieEnvOptions extends Pick<StartSwitches, 'hasCode' | 'hasDrawing'> {
  readonly folder: string;
  readonly webDir: string;

  // where nixie finds docker
  readonly path: string;

  // the image that a local build of the computer made, and the site that it opens; null leaves nixie
  // without a computer
  readonly computer: {
    readonly image: string;
    readonly site: Pick<Shop, 'port' | 'securePort'>;
  } | null;
}

// Nothing of the caller's environment passes but PATH, so a variable of a real nixie never reaches
// this one.
export function buildNixieEnv(options: NixieEnvOptions) {
  const folder = options.folder;
  const dataFolder = join(folder, 'data');

  return {
    HOME: folder,

    // a killed nixie leaves its guests' folders, so they go where the harness's stop removes them
    TMPDIR: folder,
    PATH: options.path,
    NIXIE_DATA_PATH: join(dataFolder, 'nixie.db'),
    NIXIE_FILES_DIR: join(dataFolder, 'files'),
    NIXIE_ROOT_KEY_PATH: join(dataFolder, 'root.key'),

    // off offers the switch on the page, and leaves it to the check to turn copies on
    NIXIE_REQUEST_COPIES: 'off',
    NIXIE_REQUEST_COPIES_DIR: join(dataFolder, 'request-copies'),
    NIXIE_WEB_DIR: options.webDir,
    NIXIE_MODEL_API: 'anthropic-messages',

    // nixie refuses a model that its provider catalog does not list
    NIXIE_MODEL: 'claude-haiku-5-5',
    NIXIE_MODEL_EFFORT: 'medium',
    NIXIE_MODEL_KEY_PATH: join(dataFolder, 'model.key'),
    NIXIE_MODEL_CONTEXT_WINDOW: '200000',
    NIXIE_MODEL_SEES_PICTURES: 'yes',

    // the test build runs its guests as processes, so nothing reaches an impd
    NIXIE_IMPD_URL: 'http://127.0.0.1:9',
    NIXIE_IMPD_TOKEN_PATH: join(dataFolder, 'impd.token'),
    NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    ...(options.hasCode ? { NIXIE_CODE_IMAGE: TEST_IMAGE } : {}),
    ...(options.hasDrawing ? { NIXIE_RENDER_IMAGE: DRAWING_IMAGE } : {}),
    ...(options.computer === null
      ? {}
      : {
          // nixie takes an image by its digest, and a local build has none
          NIXIE_COMPUTER_IMAGE: `computer@sha256:${'b'.repeat(64)}`,
          NIXIE_TEST_COMPUTER_IMAGE: options.computer.image,
          NIXIE_TEST_SITE_PORT: String(options.computer.site.port),
          NIXIE_TEST_SITE_SECURE_PORT: String(options.computer.site.securePort),
        }),
  };
}
