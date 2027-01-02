import { expect, test } from 'bun:test';
import { z } from 'zod';
import { dropImportedEventID } from './drop-imported-event-id.ts';

test.each([
  '{"connectionID":"grove","purpose":"conversation","actionID":"action-1","importedEventID":"event-1"}',
  '{"connectionID":"grove","purpose":"conversation","actionID":"action-1","importedEventID":null}',
])('it keeps what the permission allows and drops its import for %s', (input) => {
  const clear = z.record(z.string(), z.json()).parse(JSON.parse(input));

  expect(dropImportedEventID.up({ clear, payload: { sites: {} } })).toStrictEqual({
    clear: { connectionID: 'grove', purpose: 'conversation', actionID: 'action-1' },
    payload: { sites: {} },
  });
});
