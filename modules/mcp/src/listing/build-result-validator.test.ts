import { expect, spyOn, test } from 'bun:test';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/client/validators/ajv';
import { buildResultValidator } from './build-result-validator';

function setupTest() {
  const provider = new AjvJsonSchemaValidator();

  const getValidator = spyOn(provider, 'getValidator');

  return {
    validator: buildResultValidator(provider),
    readAskedSchemas: () => new Set(getValidator.mock.calls.map(([schema]) => schema)),
  };
}

test('it asks its provider for one schema object whatever schema each tool lists', () => {
  const ctx = setupTest();

  ctx.validator.getValidator({ type: 'object', properties: { tide: { type: 'number' } } });
  ctx.validator.getValidator({ type: 'object', properties: { berth: { type: 'string' } } });
  ctx.validator.getValidator({ type: 'object', required: ['harbour'] });

  expect(ctx.readAskedSchemas().size).toBe(1);
});

test('it accepts a result that the listed schema refuses', () => {
  const ctx = setupTest();
  const validate = ctx.validator.getValidator({ type: 'object', required: ['harbour'] });

  expect(validate({ berth: 4 })).toStrictEqual({
    valid: true,
    data: { berth: 4 },
    errorMessage: undefined,
  });
});
