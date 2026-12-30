import { expect, test } from 'bun:test';
import { readForgetNames } from '../src/operation-types/read-forget-names.ts';
import { readOperationNames } from '../src/operation-types/read-operation-names.ts';
import { webModules } from './web-modules.ts';

test('it lists every operation that erases your text, one that only the assistant may use included, so its card says older backups keep it', async () => {
  const names = await readForgetNames();

  const listed = new Set<string>(webModules.flatMap((module) => module.erasingOperations ?? []));

  const missing = names
    .filter((name) => !listed.has(name))
    .map(
      (name) =>
        `add ${name} to erasingOperations in the web module of its feature, under apps/web/src/features/`,
    );

  expect(missing).toStrictEqual([]);
});

test('it names only operations of this distribution as those that erase your text', async () => {
  // the generated types leave out a forget that only the assistant may use
  const names = [...(await readOperationNames()), ...(await readForgetNames())];

  expect(names).toIncludeAllMembers(webModules.flatMap((module) => module.erasingOperations ?? []));
});

test('it names only operations of this distribution as what each page needs', async () => {
  const names = await readOperationNames();

  expect(names).toIncludeAllMembers(webModules.flatMap((module) => module.needs ?? []));
});

test('it reads the wallet again when a card of the vault changes', () => {
  const watches = webModules.flatMap((module) => module.watches ?? []);

  expect(watches).toContainEqual({ eventKindPrefix: 'vault.', operations: ['wallet.read'] });

  expect(watches).toContainEqual({
    eventKindPrefix: 'events.erased',
    subjectPrefixes: ['vault.entry'],
    operations: ['wallet.read'],
  });
});

test('it reads a note again when a message it links to is erased, by the ID of a thread or of an inbox', () => {
  const watched = webModules
    .flatMap((module) => module.watches ?? [])
    .filter(
      (watch) =>
        watch.eventKindPrefix === 'events.erased' && watch.operations.includes('notebook.read'),
    )
    .flatMap((watch) => watch.subjectPrefixes ?? []);

  expect(watched).toIncludeAllMembers(['conversation.message', 'threads.message']);
});

test('it reads again each list and record that a forget can take words from, once nixie erases them', () => {
  // The page of the conversation hears of each erase itself, and the computer's shows a live picture.
  // No forget can take the words of the rest: browsers, amounts, settings, marks, how nixie's parts
  // are, requests to take over the computer, and tool servers, which you disconnect instead.
  const exempt = new Set<string>([
    'conversation.read-thread',
    'computer.read',
    'computer.watch',
    'calls.read',
    'coding.read-service',
    'devices.list',
    'devices.list-passkeys',
    'devices.read-lock',
    'google.read-setup',
    'health.read',
    'images.read-settings',
    'mail.connect',
    'mail.read-mailbox',
    'mcp.list-servers',
    'models.read',
    'models.read-copies',
    'models.read-sign-in',
    'notifications.read',
    'recordings.read',
    'spending.list-charges',
    'spending.read',
    'conversation.read-wake-limit',
    'texts.connect',
    'texts.read-number',
    'vault.read-lock',
    'web.connection',
  ]);

  const needs = webModules.flatMap((module) => module.needs ?? []);
  const watches = webModules.flatMap((module) => module.watches ?? []);

  const erased = new Set<string>(
    watches
      .filter((watch) => watch.eventKindPrefix === 'events.erased')
      .flatMap((watch) => watch.operations),
  );

  const missing = new Set(
    [...needs, ...watches.flatMap((watch) => watch.operations)]
      .filter((operation) => !erased.has(operation) && !exempt.has(operation))
      .map((operation) => `add a watch of events.erased that reads ${operation} again`),
  );

  expect([...missing]).toStrictEqual([]);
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

test('it gives ordinary threads the navigation entry for ongoing work', () => {
  const entries = webModules.flatMap((module) => module.nav ?? []);
  const relevant = entries.filter((entry) => /^\/(?:tasks|threads)(?:\/|$)/u.test(entry.to));

  expect(relevant).toStrictEqual([{ label: 'Threads', to: '/threads' }]);
});
