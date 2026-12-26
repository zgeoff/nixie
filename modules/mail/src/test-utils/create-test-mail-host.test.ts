import { expect, test } from 'bun:test';
import { sealedSecretMark } from '@heynixie/kernel';
import { buildRawMail } from '@heynixie/mail-text/test-utils';
import type { Outside } from '../types.ts';
import { createTestMailHost } from './create-test-mail-host.ts';

test('it lists each mail that came after a place once, and all of them again once it lost the place', async () => {
  const service = createTestMailHost();

  const out: Outside = {
    network: { fetch: () => Promise.resolve(new Response('fine')) },
    signal: new AbortController().signal,
    secret: { [sealedSecretMark]: true },
    address: 'nixie@mail.example',
  };

  const deliver = (hostID: string) => {
    service.deliver({ hostID, receivedAtMs: 1000, raw: buildRawMail() });
  };

  deliver('early');

  const begun = await service.host.begin(out);

  deliver('late');

  const read = await service.host.readChanges(out, begun);
  const again = await service.host.readChanges(out, read.cursor);

  service.loseCursors();

  const lost = await service.host.readChanges(out, again.cursor);

  expect(
    [read, again, lost].map((changes) => changes.mails.map((mail) => mail.hostID)),
  ).toStrictEqual([['late'], [], ['early', 'late']]);
});
