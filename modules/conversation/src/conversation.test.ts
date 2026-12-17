import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { conversation } from './conversation.ts';

test('it refuses to wire a receiver with a blank sender name', () => {
  expect(() => conversation().receiveFrom(' ')).toThrow();
});

test('it declares only names, tables and kinds under its own prefix', () => {
  const inbox = conversation();

  expect({
    name: inbox.name,
    owner: inbox.schema?.owner,
    operations: Object.keys(inbox.operations ?? {}),
    kinds: inbox.projections?.flatMap((projection) => projection.kinds),
  }).toStrictEqual({
    name: 'conversation',
    owner: 'conversation',
    operations: ['conversation.post', 'conversation.read', 'conversation.forget'],
    kinds: ['conversation.posted', 'conversation.received', 'conversation.context-imported'],
  });
});

test('it names no particular sender or feature in its source', () => {
  const sources = readdirSync(import.meta.dir, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.ts') && !file.endsWith('.test.ts'),
  );

  expect(sources).toContain('receive/receive-message.ts');

  expect(sources.map((file) => readFileSync(join(import.meta.dir, file), 'utf8'))).toSatisfyAll(
    (text: string) => !/reminder|schedul|notebook|garden|\bv1\b/iu.test(text),
  );
});

test('it depends on core and no other workspace package', () => {
  const manifest: unknown = JSON.parse(
    readFileSync(join(import.meta.dir, '..', 'package.json'), 'utf8'),
  );

  expect(manifest).toHaveProperty('dependencies', {
    '@heynixie/core': 'workspace:*',
    'tiny-invariant': 'catalog:',
  });

  expect(manifest).not.toHaveProperty('devDependencies');
});
