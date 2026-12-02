import { expect, test } from 'bun:test';
import type { ToolCall, ToolContext } from '@heynixie/tools/definition';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { testToolTextValues } from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { buildTimeTool } from './build-time-tool';

test('it answers in the zone of the newest message', async () => {
  const context: ToolContext = {
    callSequence: 1,
    run: {
      runID: 'run-1',
      thread: 'conversation',
      logThread: 'conversation',
      tools: ['time.now'],
      model: { model: 'model-a', profile: 'chat-direct' },
    },
  };

  const call: ToolCall = { callID: 'call-1', tool: 'time.now', input: {}, toolUseID: null };

  const tool = buildTimeTool({
    clock: createFakeClock({ startMs: Date.parse('2026-10-13T22:30:15.000Z') }),
    findTimeZone: () => Promise.resolve('Europe/London'),
    defaultZone: 'Australia/Sydney',
  });

  const outcome = await tool.run(call, context);

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      utc: '2026-10-13T22:30:15.000Z',
      local: '2026-10-13T23:30:15+01:00',
      weekday: 'Tuesday',
      timeZone: 'Europe/London',
      timeZoneFrom: 'message',
    },
  });
});

test('it answers in the configured default zone when no message carries a zone', async () => {
  const context: ToolContext = {
    callSequence: 1,
    run: {
      runID: 'run-1',
      thread: 'conversation',
      logThread: 'conversation',
      tools: ['time.now'],
      model: { model: 'model-a', profile: 'chat-direct' },
    },
  };

  const call: ToolCall = { callID: 'call-1', tool: 'time.now', input: {}, toolUseID: null };

  const tool = buildTimeTool({
    clock: createFakeClock({ startMs: Date.parse('2026-10-13T22:30:15.000Z') }),
    findTimeZone: () => Promise.resolve(null),
    defaultZone: 'Australia/Sydney',
  });

  const outcome = await tool.run(call, context);

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      utc: '2026-10-13T22:30:15.000Z',
      local: '2026-10-14T09:30:15+11:00',
      weekday: 'Wednesday',
      timeZone: 'Australia/Sydney',
      timeZoneFrom: 'default',
    },
  });
});

test('it gives a zone at UTC itself an offset of +00:00', async () => {
  const context: ToolContext = {
    callSequence: 1,
    run: {
      runID: 'run-1',
      thread: 'conversation',
      logThread: 'conversation',
      tools: ['time.now'],
      model: { model: 'model-a', profile: 'chat-direct' },
    },
  };

  const call: ToolCall = { callID: 'call-1', tool: 'time.now', input: {}, toolUseID: null };

  const tool = buildTimeTool({
    clock: createFakeClock({ startMs: Date.parse('2026-01-05T08:00:00.000Z') }),
    findTimeZone: () => Promise.resolve('Atlantic/Reykjavik'),
    defaultZone: 'Australia/Sydney',
  });

  const outcome = await tool.run(call, context);

  invariant(outcome.status === 'ok');

  expect(outcome.result['local']).toBe('2026-01-05T08:00:00+00:00');
});

test('it passes the registry rules, with a result the output schema accepts', async () => {
  const context: ToolContext = {
    callSequence: 1,
    run: {
      runID: 'run-1',
      thread: 'conversation',
      logThread: 'conversation',
      tools: ['time.now'],
      model: { model: 'model-a', profile: 'chat-direct' },
    },
  };

  const call: ToolCall = { callID: 'call-1', tool: 'time.now', input: {}, toolUseID: null };

  const tool = buildTimeTool({
    clock: createFakeClock({ startMs: Date.parse('2026-10-13T22:30:15.000Z') }),
    findTimeZone: () => Promise.resolve(null),
    defaultZone: 'Australia/Sydney',
  });

  const registered = buildToolRegistry([tool], testToolTextValues).findTool('time.now');

  invariant(registered);

  const outcome = await tool.run(call, context);

  invariant(outcome.status === 'ok');

  expect(registered.parseInput({})).toStrictEqual({ isValid: true });
  expect(registered.parseOutput(outcome.result)).toStrictEqual({ isValid: true });
});
