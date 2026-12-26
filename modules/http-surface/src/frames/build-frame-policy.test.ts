import { expect, test } from 'bun:test';
import { buildFramePolicy } from './build-frame-policy.ts';

test('it lets a page with no policy load nothing and run nothing', () => {
  expect(buildFramePolicy(undefined)).toStrictEqual({
    kind: 'built',
    policy:
      "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts",
  });
});

test('it lets a page with an empty policy run its own scripts and styles, and load nothing', () => {
  expect(buildFramePolicy({})).toStrictEqual({
    kind: 'built',
    policy:
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts",
  });
});

test('it names each origin beside what loads from it', () => {
  const policy = buildFramePolicy({
    scripts: ['https://seeds.example'],
    styles: ['https://seeds.example:8443'],
    images: ['https://seeds.example', 'http://127.0.0.1:7300'],
    fonts: ['http://[::1]:7300'],
    connects: ['wss://beds.example'],
  });

  expect(policy).toStrictEqual({
    kind: 'built',
    policy: [
      "default-src 'none'",
      "script-src 'unsafe-inline' https://seeds.example",
      "style-src 'unsafe-inline' https://seeds.example:8443",
      'img-src https://seeds.example http://127.0.0.1:7300',
      'font-src http://[::1]:7300',
      'connect-src wss://beds.example',
      "base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts",
    ].join('; '),
  });
});

test('it lets pictures and fonts come from the page itself', () => {
  const policy = buildFramePolicy({
    images: ['https://seeds.example', 'data:'],
    fonts: ['data:'],
  });

  expect(policy).toStrictEqual({
    kind: 'built',
    policy: [
      "default-src 'none'",
      "script-src 'unsafe-inline'",
      "style-src 'unsafe-inline'",
      'img-src https://seeds.example data:',
      'font-src data:',
      "base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts",
    ].join('; '),
  });
});

test.each([
  ['scripts', 'script-src'],
  ['styles', 'style-src'],
  ['connects', 'connect-src'],
])('it refuses data: in %s', (name, directive) => {
  expect(buildFramePolicy({ [name]: ['data:'] })).toStrictEqual({ kind: 'refused', directive });
});

test.each([
  'https://seeds.example/',
  'https://seeds.example/packets',
  'https://seeds.example; connect-src https://weeds.example',
  'https://seeds.example;sandbox',
  'https://seeds.example https://weeds.example',
  'https://*.example',
  'https://you@seeds.example',
  'https://SEEDS.example',
  'https://seeds.example:443',
  'https:',
  'data:image/png',
  'data: https://weeds.example',
  'DATA:',
  'blob:',
  'seeds.example',
  "'self'",
  '*',
  '',
])('it refuses %j, which is no whole origin', (image) => {
  expect(buildFramePolicy({ images: [image] })).toStrictEqual({
    kind: 'refused',
    directive: 'img-src',
  });
});
