import { expect, test } from 'bun:test';
import { buildStaleFilePaths } from './build-stale-file-paths.ts';

test('it names the VNC socket and the display lock and socket', () => {
  expect(
    buildStaleFilePaths({
      display: ':99',
      vncSocketPath: '/run/nixie-vnc/vnc.sock',
      tmpFolder: '/tmp',
    }),
  ).toStrictEqual(['/run/nixie-vnc/vnc.sock', '/tmp/.X99-lock', '/tmp/.X11-unix/X99']);
});
