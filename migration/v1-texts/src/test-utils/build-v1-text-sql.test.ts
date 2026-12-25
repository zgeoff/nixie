import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { buildV1TextSQL } from './build-v1-text-sql.ts';

test('it builds both tables of the phone and fills them', () => {
  const v1 = createV1TestSource({
    records: [],
    extraSQL: buildV1TextSQL(
      [{ textID: 't-1', shortID: 'aa1', providerID: 'SM1', receivedAtMs: 5000, sequence: 6 }],
      ['act-1'],
    ),
  });

  onTestFinished(() => {
    v1.close();
  });

  expect({
    texts: v1.source.all('SELECT text_id, message_id, received_at FROM phone_texts'),
    claims: v1.source.all('SELECT action_id FROM phone_send_claims'),
  }).toStrictEqual({
    texts: [{ text_id: 't-1', message_id: 'SM1', received_at: 5000 }],
    claims: [{ action_id: 'act-1' }],
  });
});
