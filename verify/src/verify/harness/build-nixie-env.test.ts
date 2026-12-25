import { expect, test } from 'bun:test';
import { buildNixieEnv } from './build-nixie-env.ts';

test.each([
  [{ hasCode: false, hasDrawing: false }, []],
  [{ hasCode: false, hasDrawing: true }, ['NIXIE_RENDER_IMAGE']],
  [{ hasCode: true, hasDrawing: false }, ['NIXIE_CODE_IMAGE']],
  [{ hasCode: true, hasDrawing: true }, ['NIXIE_CODE_IMAGE', 'NIXIE_RENDER_IMAGE']],
])('it sets the image of each switch that is on, with %j', (switches, names: string[]) => {
  const env = buildNixieEnv({
    folder: '/scratch',
    webDir: '/scratch/web',
    path: '/usr/bin',
    ...switches,
  });

  const set = Object.keys(env).filter((name) =>
    ['NIXIE_CODE_IMAGE', 'NIXIE_RENDER_IMAGE'].includes(name),
  );

  expect(set).toStrictEqual(names);
});
