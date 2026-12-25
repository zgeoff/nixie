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

test.each(['time.', 'conversation.quiet-'])(
  'it lists the tasks again on each event that starts with %s, which can move when one goes on',
  (prefix) => {
    const watches = webModules.flatMap((module) => module.watches ?? []);

    expect(watches).toContainEqual({ eventKindPrefix: prefix, operations: ['tasks.list'] });
  },
);

test('it reads the wallet again when a card of the vault changes', () => {
  const watches = webModules.flatMap((module) => module.watches ?? []);

  expect(watches).toContainEqual({ eventKindPrefix: 'vault.', operations: ['wallet.read'] });
});

test('it reads the zone nixie is set to from one module', () => {
  const readers = webModules.filter((module) => module.readZone !== undefined);

  expect(readers.map((module) => module.name)).toStrictEqual(['time']);
});

test('it gives each type of subject one owner, whose forget the page runs', () => {
  const types = webModules.flatMap((module) => module.subjects?.types ?? []);
  const shared = types.filter((type, index) => types.indexOf(type) !== index);

  expect(shared).toStrictEqual([]);
});
