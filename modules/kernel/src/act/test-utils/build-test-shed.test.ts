import { expect, test } from 'bun:test';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestShed } from './build-test-shed.ts';

test('it digs through the outside the test gives, counting each dig', async () => {
  const outside = {
    digs: 0,
    dig: () => Promise.resolve('dug'),
    tools: 0,
    counting: () => {},
    pinning: () => {},
    inspected: () => {},
  };

  const host = await startTestHost({ features: [buildTestShed(outside)] });
  const result = await host.capability().act('shed.dig', { bed: 'north' });

  expect({ result, digs: outside.digs }).toStrictEqual({
    result: {
      kind: 'done',
      actionID: expect.any(String),
      value: 'dug',
      sources: [],
      changed: 'north',
    },
    digs: 1,
  });
});

test('it takes the label under the field name the test gives', async () => {
  const outside = {
    digs: 0,
    dig: () => Promise.resolve('dug'),
    tools: 0,
    counting: () => {},
    pinning: () => {},
    inspected: () => {},
  };

  const host = await startTestHost({
    features: [buildTestShed(outside, 'title')],
  });

  const result = await host.capability().actByName('shed.label', { title: 'Tools' });

  expect(result.kind).toBe('done');
});

test('it fails a note when the pinning the test gives throws', async () => {
  const outside = {
    digs: 0,
    dig: () => Promise.resolve('dug'),
    tools: 0,
    counting: () => {},
    pinning: () => {
      throw new Error('the door is jammed');
    },
    inspected: () => {},
  };

  const host = await startTestHost({ features: [buildTestShed(outside)] });

  const result = await host
    .capability()
    .act('shed.note', { text: 'the key is under the pot', isPrivate: false });

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: expect.stringContaining('the door is jammed'),
    isPrivate: true,
  });
});
