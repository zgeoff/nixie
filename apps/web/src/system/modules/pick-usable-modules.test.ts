import { expect, test } from 'bun:test';
import { pickUsableModules } from './pick-usable-modules.ts';

test('it leaves out a module only when the session holds none of the operations it needs', () => {
  const usable = pickUsableModules(
    [
      { name: 'garden', needs: ['garden.list-beds', 'garden.water'] },
      { name: 'shed', needs: ['shed.list-tools'] },
      { name: 'weather' },
      { name: 'about', needs: [] },
    ],
    new Set(['garden.water']),
  );

  expect(usable.map((module) => module.name)).toStrictEqual(['garden', 'weather', 'about']);
});
