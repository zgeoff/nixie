import { expect, test } from 'bun:test';
import { buildReadResponse } from './build-read-response.ts';

test('it runs the callback once the whole text is read, and not before', async () => {
  const steps: string[] = [];

  const response = buildReadResponse('three letters', () => {
    steps.push('read');
  });

  await Promise.resolve();

  steps.push('waited');

  const text = await response.text();

  expect({ text, isOK: response.ok, steps }).toStrictEqual({
    text: 'three letters',
    isOK: true,
    steps: ['waited', 'read'],
  });
});
