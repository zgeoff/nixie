import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import { createPostOffice } from './create-post-office.ts';

test('it keeps each parcel until the test answers, then gives the receipt', async () => {
  const office = createPostOffice();

  const host = await startTestHost({ features: [office.buildFeature()], workers: 'running' });
  const began = await host.capability().actByName('post.send', { to: 'the allotment' });

  await waitFor(() => {
    expect(office.sent).toStrictEqual(['the allotment']);
  });

  office.answer('receipt 14');

  const ended = await waitFor(async () => {
    const read = await host.capability().actByName('kernel.result', {
      actionID: 'actionID' in began ? began.actionID : null,
    });

    expect(read).toMatchObject({ value: { result: { kind: 'sent' } } });

    return read;
  });

  expect({ began: began.kind, ended }).toMatchObject({
    began: 'sending',
    ended: { value: { result: { outcome: { kind: 'done', sent: 'receipt 14' } } } },
  });
});
