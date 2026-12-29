import { expect, test } from 'bun:test';
import { readNixieSettings } from '../config/read-nixie-settings.ts';
import { pickModelSettings } from './pick-model-settings.ts';

function setupTest() {
  return {
    full: {
      NIXIE_IMPD_URL: 'http://127.0.0.1:7070',
      NIXIE_IMPD_TOKEN_PATH: '/run/secrets/impd-token',
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    },
  };
}

test('it reads the sandbox host and its image, with the token left in its file', () => {
  const ctx = setupTest();

  expect(pickModelSettings(readNixieSettings(ctx.full).settings)).toStrictEqual({
    kind: 'set',
    settings: {
      impdURL: 'http://127.0.0.1:7070',
      impdTokenPath: '/run/secrets/impd-token',
      image: `guest@sha256:${'a'.repeat(64)}`,
      codeImage: null,
      computerImage: null,
      renderImage: null,
    },
  });
});

test.each([['NIXIE_IMPD_URL'], ['NIXIE_IMPD_TOKEN_PATH'], ['NIXIE_MODEL_IMAGE']])(
  'it refuses a sandbox host whose settings leave out %s',
  (name) => {
    const ctx = setupTest();
    const settings = readNixieSettings({ ...ctx.full, [name]: '' }).settings;

    expect(pickModelSettings(settings)).toStrictEqual({
      kind: 'invalid',
      issue: `a sandbox host needs all of NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE, so set ${name} too`,
    });
  },
);

test('it names every missing setting in a fixed order, reading empty and undefined as unset', () => {
  const settings = readNixieSettings({
    NIXIE_MODEL_IMAGE: '',
    NIXIE_IMPD_URL: undefined,
    NIXIE_IMPD_TOKEN_PATH: '/run/secrets/impd-token',
  }).settings;

  expect(pickModelSettings(settings)).toStrictEqual({
    kind: 'invalid',
    issue:
      'a sandbox host needs all of NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE, so set NIXIE_IMPD_URL, NIXIE_MODEL_IMAGE too',
  });
});

test.each([
  ['NIXIE_CODE_IMAGE', 'codeImage', 'code@sha256:b2', 'code@sha256:b2'],
  ['NIXIE_COMPUTER_IMAGE', 'computerImage', 'computer@sha256:d4', 'computer@sha256:d4'],
  ['NIXIE_COMPUTER_IMAGE', 'computerImage', '', null],
  ['NIXIE_RENDER_IMAGE', 'renderImage', 'render@sha256:c3', 'render@sha256:c3'],
])('it reads %s as %s from %p', (name, field, written, image) => {
  const ctx = setupTest();
  const settings = readNixieSettings({ ...ctx.full, [name]: written }).settings;

  expect(pickModelSettings(settings)).toStrictEqual({
    kind: 'set',
    settings: {
      impdURL: 'http://127.0.0.1:7070',
      impdTokenPath: '/run/secrets/impd-token',
      image: `guest@sha256:${'a'.repeat(64)}`,
      codeImage: null,
      computerImage: null,
      renderImage: null,
      [field]: image,
    },
  });
});

test.each([
  [
    'every sandbox image',
    {
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
      NIXIE_CODE_IMAGE: `code@sha256:${'b'.repeat(64)}`,
      NIXIE_COMPUTER_IMAGE: `computer@sha256:${'d'.repeat(64)}`,
      NIXIE_RENDER_IMAGE: `render@sha256:${'c'.repeat(64)}`,
    },
  ],
  ['an empty code image', { NIXIE_CODE_IMAGE: '' }],
  [
    'the model settings of an earlier release',
    {
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
      NIXIE_MODEL_KEY_PATH: '/run/secrets/model-key',
    },
  ],
])('it runs no model on %s and no sandbox host', (_name, env) => {
  expect(pickModelSettings(readNixieSettings(env).settings)).toStrictEqual({ kind: 'none' });
});
