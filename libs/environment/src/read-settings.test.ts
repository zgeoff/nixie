import { expect, test } from 'bun:test';
import { z } from 'zod';
import { readSettings } from './read-settings.ts';

function setupTest() {
  const schema = z.object({
    SHED_DOOR: z.string().optional(),
    SHED_ROOF_COLOUR: z.string().default('green'),
    SHED_PORT: z.string().regex(/^\d+$/u, 'must be a port number').transform(Number).optional(),
  });

  return {
    read: (env: Readonly<Record<string, string | undefined>>) =>
      readSettings({
        env,
        prefix: 'SHED_',
        schema,
        elsewhere: { SHED_KEY: 'it belongs to the gate, and nixie must not hold it' },
      }),
  };
}

test('it reads each setting, fills in a default, and leaves other variables alone', () => {
  const ctx = setupTest();

  expect(ctx.read({ SHED_DOOR: 'oak', SHED_PORT: '8080', PATH: '/usr/bin' })).toStrictEqual({
    kind: 'read',
    settings: { SHED_DOOR: 'oak', SHED_PORT: 8080, SHED_ROOF_COLOUR: 'green' },
    unknownKeys: [],
  });
});

test('it counts an empty value as left out, for a name it knows and one it does not', () => {
  const ctx = setupTest();

  expect(
    ctx.read({ SHED_ROOF_COLOUR: '', SHED_DOOR: undefined, SHED_WINDOW: '', SHED_KEY: '' }),
  ).toStrictEqual({
    kind: 'read',
    settings: { SHED_ROOF_COLOUR: 'green' },
    unknownKeys: [],
  });
});

test('it lists every unknown name, sorted and without its value, and reads the rest', () => {
  const ctx = setupTest();

  const read = ctx.read({
    SHED_WINDOW: 'marker-larkspur',
    SHED_ROOF_COLOR: 'marker-larkspur',
    SHED_KEY: 'marker-larkspur',
    SHED_DOOR: 'oak',
  });

  expect(read).toStrictEqual({
    kind: 'read',
    settings: { SHED_DOOR: 'oak', SHED_ROOF_COLOUR: 'green' },
    unknownKeys: [
      { key: 'SHED_KEY', hint: 'it belongs to the gate, and nixie must not hold it' },
      { key: 'SHED_ROOF_COLOR', hint: 'did you mean SHED_ROOF_COLOUR?' },
      { key: 'SHED_WINDOW' },
    ],
  });
});

test('it refuses a value it can not read without repeating it, and still reads the rest', () => {
  const ctx = setupTest();

  const read = ctx.read({
    SHED_WINDOW: 'marker-larkspur',
    SHED_PORT: 'marker-larkspur',
    SHED_DOOR: 'oak',
  });

  expect(read).toStrictEqual({
    kind: 'refused',
    lines: ['refused bad-setting: SHED_PORT must be a port number'],
    settings: { SHED_DOOR: 'oak', SHED_ROOF_COLOUR: 'green' },
    unknownKeys: [{ key: 'SHED_WINDOW' }],
  });
});

test.each([
  ['SHED_SERVICE_HOST', '10.0.0.7'],
  ['SHED_SERVICE_PORT', '80'],
  ['SHED_SERVICE_PORT_HTTP', '80'],
  ['SHED_PORT_80_TCP_ADDR', '10.0.0.7'],
  ['SHED_WEB_PORT', 'tcp://10.0.0.7:80'],
])('it says how to stop Kubernetes adding %s', (name, value) => {
  const ctx = setupTest();

  expect(ctx.read({ [name]: value })).toStrictEqual({
    kind: 'read',
    settings: { SHED_ROOF_COLOUR: 'green' },
    unknownKeys: [
      { key: name, hint: 'Kubernetes adds it: set enableServiceLinks: false on the pod' },
    ],
  });
});

test('it says how to stop Kubernetes setting a port that nixie reads itself', () => {
  const ctx = setupTest();

  expect(ctx.read({ SHED_PORT: 'tcp://10.0.0.7:80' })).toStrictEqual({
    kind: 'refused',
    lines: [
      'refused bad-setting: SHED_PORT holds an address that Kubernetes adds: set enableServiceLinks: false on the pod',
    ],
    settings: { SHED_ROOF_COLOUR: 'green' },
    unknownKeys: [],
  });
});

test('it keeps its own hint for an address set on a setting that is no port', () => {
  const ctx = setupTest();

  expect(ctx.read({ SHED_ROOF_COLOR: 'tcp://10.0.0.7:80' })).toStrictEqual({
    kind: 'read',
    settings: { SHED_ROOF_COLOUR: 'green' },
    unknownKeys: [{ key: 'SHED_ROOF_COLOR', hint: 'did you mean SHED_ROOF_COLOUR?' }],
  });
});
