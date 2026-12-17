import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readWebClientBuild } from './read-web-client-build.ts';

test('it builds the client once and returns the same folder after', () => {
  const first = readWebClientBuild();
  const second = readWebClientBuild();

  expect({
    isSame: first === second,
    hasPage: existsSync(join(first, 'index.html')),
  }).toStrictEqual({
    isSame: true,
    hasPage: true,
  });
});
