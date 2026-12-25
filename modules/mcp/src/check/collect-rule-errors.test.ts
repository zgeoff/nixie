import { expect, test } from 'bun:test';
import type { OutputUnit } from '@cfworker/json-schema';
import { collectRuleErrors } from './collect-rule-errors.ts';

test('it keeps the errors as they are when it would drop every one', () => {
  const wrapper: OutputUnit = {
    keyword: 'allOf',
    keywordLocation: '#/allOf',
    instanceLocation: '#',
    error: 'Instance does not match every subschema.',
  };

  expect(collectRuleErrors([wrapper])).toStrictEqual([wrapper]);
});

test('it reads each error of a long list a few times at most', () => {
  const reads = { count: 0 };

  const errors = new Proxy(
    Array.from({ length: 2000 }, (_, index): OutputUnit => ({
      keyword: 'type',
      keywordLocation: `#/items/type`,
      instanceLocation: `#/${String(index)}`,
      error: 'Instance type "string" is invalid. Expected "number".',
    })),
    {
      get: (target, key, receiver) => {
        if (typeof key === 'string' && /^\d+$/u.test(key)) {
          reads.count += 1;
        }

        const value: unknown = Reflect.get(target, key, receiver);

        return value;
      },
    },
  );

  collectRuleErrors(errors);

  expect(reads.count).toBeLessThanOrEqual(2000 * 3);
});

test('it reads each error of a deep chain of anyOf a few times at most', () => {
  const reads = { count: 0 };

  const errors = new Proxy(
    Array.from({ length: 200 }, (_, depth): OutputUnit => ({
      keyword: 'anyOf',
      keywordLocation: `#${'/anyOf/0'.repeat(depth)}/anyOf`,
      instanceLocation: '#',
      error: 'Instance does not match any subschemas.',
    })),
    {
      get: (target, key, receiver) => {
        if (typeof key === 'string' && /^\d+$/u.test(key)) {
          reads.count += 1;
        }

        const value: unknown = Reflect.get(target, key, receiver);

        return value;
      },
    },
  );

  collectRuleErrors(errors);

  expect(reads.count).toBeLessThanOrEqual(200 * 3);
});

test('it keeps the rule errors under an anyOf ahead of the anyOf line', () => {
  const wrapper: OutputUnit = {
    keyword: 'properties',
    keywordLocation: '#/properties',
    instanceLocation: '#',
    error: 'Property "tide" does not match schema.',
  };

  const anyOf: OutputUnit = {
    keyword: 'anyOf',
    keywordLocation: '#/properties/tide/anyOf',
    instanceLocation: '#/tide',
    error: 'Instance does not match any subschemas.',
  };

  const notNumber: OutputUnit = {
    keyword: 'type',
    keywordLocation: '#/properties/tide/anyOf/0/type',
    instanceLocation: '#/tide',
    error: 'Instance type "boolean" is invalid. Expected "number".',
  };

  const notString: OutputUnit = {
    keyword: 'type',
    keywordLocation: '#/properties/tide/anyOf/1/type',
    instanceLocation: '#/tide',
    error: 'Instance type "boolean" is invalid. Expected "string".',
  };

  const missing: OutputUnit = {
    keyword: 'required',
    keywordLocation: '#/required',
    instanceLocation: '#',
    error: 'Instance does not have required property "berth".',
  };

  expect(collectRuleErrors([wrapper, anyOf, notNumber, notString, missing])).toStrictEqual([
    notNumber,
    notString,
    anyOf,
    missing,
  ]);
});
