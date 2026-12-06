import { expect, test } from 'bun:test';
import { Validator, format } from '@cfworker/json-schema';
import { findConfigProblem } from './find-config-problem.ts';

test('it finds no problem when the schema accepts the config', () => {
  expect(
    findConfigProblem(
      {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: { server: { type: 'object', properties: { port: { type: 'number' } } } },
        additionalProperties: false,
      },
      { server: { port: 8080 } },
    ),
  ).toBeNull();
});

test('it names a section that the schema does not know', () => {
  expect(
    findConfigProblem(
      {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: { server: { type: 'object', properties: { port: { type: 'number' } } } },
        additionalProperties: false,
      },
      { server: {}, computer: {} },
    ),
  ).toBe('the config must NOT have additional properties');
});

test('it names the path of a value of the wrong type', () => {
  expect(
    findConfigProblem(
      {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: { server: { type: 'object', properties: { port: { type: 'number' } } } },
        additionalProperties: false,
      },
      { server: { port: 'high' } },
    ),
  ).toBe('/server/port must be number');
});

test('it leaves a format of the schema unchecked', () => {
  expect(
    findConfigProblem(
      {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: { server: { type: 'string', format: 'uri' } },
      },
      { server: 'not a URL' },
    ),
  ).toBeNull();
});

test('it leaves the format table of cfworker as it found it', () => {
  findConfigProblem({ type: 'string', format: 'uri' }, 'not a URL');

  expect(format['uri']?.('not a URL')).toBe(false);
});

test('it leaves a format named like an inherited method unchecked', () => {
  expect(
    findConfigProblem(
      {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: { grove: { type: 'string', format: 'hasOwnProperty' } },
      },
      { grove: 'orchard' },
    ),
  ).toBeNull();
});

test('it leaves cfworker able to check a later schema after a format named __proto__', () => {
  findConfigProblem({ type: 'string', format: '__proto__' }, 'orchard');

  expect(
    new Validator({ type: 'string', format: 'bind' }, '2020-12', false).validate('orchard'),
  ).toStrictEqual({ valid: true, errors: [] });
});
