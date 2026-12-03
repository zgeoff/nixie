import { expect, test } from 'bun:test';
import { collectToolTextFailures } from './collect-tool-text-failures';

test('it finds a field with no description at any depth, and names its path', () => {
  const failures = collectToolTextFailures([
    {
      name: 'notes.write',
      description: 'Writes a note.',
      input: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'the title' },
          tags: {
            type: 'array',
            description: 'the tags',
            items: { type: 'object', properties: { label: { type: 'string' } } },
          },
          kind: { anyOf: [{ type: 'object', properties: { size: { type: 'number' } } }] },
        },
      },
    },
  ]);

  expect(failures.map((failure) => [failure.tool, failure.rule, failure.path])).toStrictEqual([
    ['notes.write', 'field-description', 'input.tags.label'],
    ['notes.write', 'field-description', 'input.kind'],
    ['notes.write', 'field-description', 'input.kind.size'],
  ]);
});

test('it leaves a field with one enum value without a description', () => {
  const failures = collectToolTextFailures([
    {
      name: 'notes.write',
      description: 'Writes a note.',
      input: { type: 'object', properties: { op: { type: 'string', enum: ['write'] } } },
    },
  ]);

  expect(failures).toStrictEqual([]);
});

test('it finds each of "the owner" and "the user", in any case and whole words, in a description and a field description', () => {
  const failures = collectToolTextFailures([
    {
      name: 'notes.write',
      description: 'Tell The Owner what you wrote. A theowner is no match.',
      input: {
        type: 'object',
        properties: { to: { type: 'string', description: 'ask the user first' } },
      },
    },
  ]);

  expect(failures.map((failure) => [failure.rule, failure.path])).toStrictEqual([
    ['owner-word', 'description'],
    ['owner-word', 'input.to.description'],
  ]);
});

test('it says which tool, path and rule to fix in each message', () => {
  const failures = collectToolTextFailures([
    {
      name: 'notes.write',
      description: 'Plain.',
      input: { type: 'object', properties: { to: { type: 'string' } } },
    },
  ]);

  expect(failures.map((failure) => failure.message)).toStrictEqual([
    'the tool notes.write has no description for the field input.to; describe what the field takes',
  ]);
});

test('it finds an undocumented field and an owner word in an object that a $ref points to', () => {
  const failures = collectToolTextFailures([
    {
      name: 'notes.write',
      description: 'Writes a note.',
      input: {
        type: 'object',
        properties: { target: { $ref: '#/$defs/target', description: 'where it goes' } },
        $defs: {
          target: {
            type: 'object',
            properties: {
              folder: { type: 'string' },
              label: { type: 'string', description: 'shown to the user' },
            },
          },
        },
      },
    },
  ]);

  expect(failures.map((failure) => [failure.rule, failure.path])).toStrictEqual([
    ['field-description', 'input.$defs.target.folder'],
    ['owner-word', 'input.$defs.target.label.description'],
  ]);
});

test('it finds a field whose description is blank', () => {
  const failures = collectToolTextFailures([
    {
      name: 'notes.write',
      description: 'Writes a note.',
      input: {
        type: 'object',
        properties: { title: { type: 'string', description: '  ' } },
      },
    },
  ]);

  expect(failures.map((failure) => [failure.rule, failure.path])).toStrictEqual([
    ['field-description', 'input.title'],
  ]);
});

test('it does not read the text of a const or an enum value as a schema', () => {
  const failures = collectToolTextFailures([
    {
      name: 'notes.write',
      description: 'Writes a note.',
      input: {
        type: 'object',
        properties: {
          kind: {
            description: 'the kind',
            enum: [{ properties: { bare: {} }, description: 'the user' }, 'x'],
          },
        },
      },
    },
  ]);

  expect(failures).toStrictEqual([]);
});
