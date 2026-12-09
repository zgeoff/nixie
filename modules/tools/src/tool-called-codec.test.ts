import { expect, test } from 'bun:test';
import { toolCalledCodec } from './tool-called-codec';

test('it decodes the payload a writer encodes', () => {
  const payload = toolCalledCodec.encode({
    callID: 'call-1',
    runID: 'run-1',
    toolUseID: 'toolu_1',
    tool: 'web.fetch',
    model: 'claude-test-1',
    profile: 'chat-direct',
  });

  expect(toolCalledCodec.decode(payload)).toStrictEqual({
    callID: 'call-1',
    runID: 'run-1',
    toolUseID: 'toolu_1',
    tool: 'web.fetch',
    model: 'claude-test-1',
    profile: 'chat-direct',
  });
});

test('it decodes the call key of a keyed call', () => {
  const payload = toolCalledCodec.encode({
    callID: 'call-1',
    runID: 'run-1',
    toolUseID: null,
    tool: 'web.fetch',
    callKey: '14:0',
  });

  expect(toolCalledCodec.decode(payload)).toStrictEqual({
    callID: 'call-1',
    runID: 'run-1',
    toolUseID: null,
    tool: 'web.fetch',
    callKey: '14:0',
  });
});

test.each(['sample text', 'toolu_01Abc', '14:0 sample', '14', ':0', '-1:0'])(
  'it refuses the call key %p, which is no record sequence and call place',
  (callKey) => {
    expect(() =>
      toolCalledCodec.encode({
        callID: 'call-1',
        runID: 'run-1',
        toolUseID: null,
        tool: 'web.fetch',
        callKey,
      }),
    ).toThrow(/"path": \[\s+"callKey"\s+\]/u);
  },
);

test('it refuses an action hash in the payload, where an erasure of the arguments never reaches', () => {
  expect(() =>
    toolCalledCodec.parse({
      callID: 'call-1',
      runID: 'run-1',
      toolUseID: null,
      tool: 'web.fetch',
      actionHash: 'sha256:5d1e',
    }),
  ).toThrow(/actionHash/u);
});

test('it decodes a call from before nixie recorded the model and profile', () => {
  expect(
    toolCalledCodec.decode({
      callID: 'call-1',
      runID: 'run-1',
      toolUseID: null,
      tool: 'web.fetch',
    }),
  ).toStrictEqual({ callID: 'call-1', runID: 'run-1', toolUseID: null, tool: 'web.fetch' });
});

test('it refuses a call that names no tool', () => {
  expect(() =>
    toolCalledCodec.decode({ callID: 'call-1', runID: 'run-1', toolUseID: null }),
  ).toThrow(/"path": \[\s+"tool"\s+\]/u);
});
