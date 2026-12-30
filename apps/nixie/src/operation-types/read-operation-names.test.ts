import { expect, test } from 'bun:test';
import { readOperationNames } from './read-operation-names.ts';

test("it reads every operation's name, and no name from inside one", async () => {
  const names = await readOperationNames();

  expect(names).toIncludeAllMembers([
    'kernel.answer',
    'notebook.forget',
    'conversation.set-wake-limit',
  ]);

  expect(names).toSatisfyAll((name: string) => /^[a-z-]+\.[a-z-]+$/u.test(name));
  expect(new Set(names)).toHaveProperty('size', names.length);
});
