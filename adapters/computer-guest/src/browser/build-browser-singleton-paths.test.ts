import { expect, test } from 'bun:test';
import { buildBrowserSingletonPaths } from './build-browser-singleton-paths.ts';

test('it names the 3 singleton links and nothing else of the profile', () => {
  expect(buildBrowserSingletonPaths('/home/computer/profile')).toStrictEqual([
    '/home/computer/profile/SingletonLock',
    '/home/computer/profile/SingletonSocket',
    '/home/computer/profile/SingletonCookie',
  ]);
});
