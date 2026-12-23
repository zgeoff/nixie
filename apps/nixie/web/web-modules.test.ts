import { expect, test } from 'bun:test';
import { readOperationNames } from '../src/operation-types/read-operation-names.ts';
import { webModules } from './web-modules.ts';

test('it lists every operation that erases your text, so its card says older backups keep it', async () => {
  const names = await readOperationNames();

  const listed = new Set<string>(webModules.flatMap((module) => module.erasingOperations ?? []));

  // the kernel's own forget belongs to no feature
  const missing = names
    .filter((name) => name.endsWith('.forget') && name !== 'kernel.forget' && !listed.has(name))
    .map(
      (name) =>
        `add ${name} to erasingOperations in the web module of its feature, under apps/web/src/features/`,
    );

  expect(missing).toStrictEqual([]);
});

test('it names only operations of this distribution as what each page needs', async () => {
  const names = await readOperationNames();

  expect(names).toIncludeAllMembers(webModules.flatMap((module) => module.needs ?? []));
});
