import { expect, test } from 'bun:test';
import { buildMockWireEvent } from '../../../system/test-utils/build-mock-wire-event.ts';
import { parseStoppedActions } from './parse-stopped-actions.ts';

test('it reads the actions whose sends a Stop called off', () => {
  const event = buildMockWireEvent({
    eventKind: 'conversation.stopped',
    clear: { sends: [{ actionID: 'action-1', sendID: 'send-1' }] },
  });

  expect(parseStoppedActions(event)).toStrictEqual(['action-1']);
});

test('it reads none from any other event', () => {
  const event = buildMockWireEvent({ clear: { sends: [{ actionID: 'action-1' }] } });

  expect(parseStoppedActions(event)).toStrictEqual([]);
});
