import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { CALL_MESSAGE_TYPES } from './call-message-types.ts';

test('it says which call a stored report is about, so the report links to its transcript', () => {
  const about = CALL_MESSAGE_TYPES.report.pickAbout?.({
    callID: field.id('calls.call').parse('call-1'),
    threadID: field.id('threads.thread').parse('calls/call-1'),
    minutes: 2,
    summary: null,
    actions: [],
    unheard: [],
  });

  expect(about).toStrictEqual({ type: 'calls.call', id: 'call-1' });
});
