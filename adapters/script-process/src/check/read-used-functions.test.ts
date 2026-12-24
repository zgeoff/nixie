import { expect, test } from 'bun:test';
import { readUsedFunctions } from './read-used-functions.ts';

test('it gives the functions that a script uses', async () => {
  const used = await readUsedFunctions("return nixie.garden.water({ bed: 'roses' });");

  expect(used).toStrictEqual({
    kind: 'found',
    functions: [{ area: 'garden', name: 'water', line: 1 }],
  });
});

test('it refuses a script that nests deep enough to crash its parser', async () => {
  const used = await readUsedFunctions('{'.repeat(20_000) + '}'.repeat(20_000));

  expect(used).toStrictEqual({
    kind: 'refused',
    message: 'nests too deep to read. Write it with fewer levels',
  });
});
