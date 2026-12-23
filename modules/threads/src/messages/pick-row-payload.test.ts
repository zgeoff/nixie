import { expect, test } from 'bun:test';
import { pickRowPayload } from './pick-row-payload.ts';

test('it gives nothing for words that do not fit, so one message never holds up the others', () => {
  const said = pickRowPayload(
    { from_kind: 'self', type: 'threads.text' },
    { kind: 'present', payload: { value: { text: 42 } } },
  );

  expect(said).toBeNull();
});
