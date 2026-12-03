import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestCoding } from '../test-utils';

test('it advertises coding.start as a plain object with no oneOf, anyOf, allOf or not at its root', async () => {
  const ctx = await startTestCoding();

  const tool = ctx.tools.get('coding.start');

  invariant(tool, 'the coding tools include coding.start');

  expect(tool.input).toMatchObject({ type: 'object' });
  expect(Object.keys(tool.input)).not.toIncludeAnyMembers(['oneOf', 'anyOf', 'allOf', 'not']);
});
