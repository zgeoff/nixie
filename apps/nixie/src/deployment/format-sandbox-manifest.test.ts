import { expect, test } from 'bun:test';
import { formatSandboxManifest } from './format-sandbox-manifest.ts';

test.each([
  [
    'each image that is set',
    {
      NIXIE_MODEL_IMAGE: 'bun@sha256:a1',
      NIXIE_CODE_IMAGE: 'code@sha256:b2',
      NIXIE_COMPUTER_IMAGE: 'computer@sha256:d4',
      NIXIE_RENDER_IMAGE: 'draw@sha256:c3',
    },
    '{"model":"bun@sha256:a1","code":"code@sha256:b2","computer":"computer@sha256:d4","draw":"draw@sha256:c3"}',
  ],
  ['no image that is unset', { NIXIE_MODEL_IMAGE: 'bun@sha256:a1' }, '{"model":"bun@sha256:a1"}'],
])('it prints %s', (_name, settings, printed) => {
  expect(formatSandboxManifest(settings)).toBe(printed);
});
