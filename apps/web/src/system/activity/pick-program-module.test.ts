import { expect, test } from 'bun:test';
import { pickProgramModule } from './pick-program-module.ts';

test.each([
  { name: 'the module whose program ran', operation: 'code.run', module: 'files' },
  { name: 'none for an action that runs no program', operation: 'notebook.write', module: null },
])('it names $name', (row) => {
  const picked = pickProgramModule(row.operation, [
    { name: 'notebook' },
    { name: 'files', programOperations: ['code.run'] },
  ]);

  expect(picked).toBe(row.module);
});
