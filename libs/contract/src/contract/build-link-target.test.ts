import { expect, test } from 'bun:test';
import { buildLinkTarget } from './build-link-target';

test.each<[string, ReturnType<typeof buildLinkTarget>]>([
  ['http://127.0.0.1:8787', { origin: 'http://127.0.0.1:8787', url: '/rpc' }],
  ['http://127.0.0.1:8787/', { origin: 'http://127.0.0.1:8787', url: '/rpc' }],
  [
    'https://nixie.example.test/garden',
    { origin: 'https://nixie.example.test', url: '/garden/rpc' },
  ],
  [
    'https://nixie.example.test/garden/shed/',
    { origin: 'https://nixie.example.test', url: '/garden/shed/rpc' },
  ],
  [
    'https://nixie.example.test?bed=north',
    { origin: 'https://nixie.example.test', url: '/rpc?bed=north' },
  ],
  [
    'https://nixie.example.test/garden/?bed=north&row=2',
    { origin: 'https://nixie.example.test', url: '/garden/rpc?bed=north&row=2' },
  ],
])('it splits the base URL %s into an origin and the path of every call', (baseURL, target) => {
  expect(buildLinkTarget(baseURL)).toStrictEqual(target);
});

test('it throws for a base URL with no origin', () => {
  expect(() => buildLinkTarget('/garden')).toThrow();
});
