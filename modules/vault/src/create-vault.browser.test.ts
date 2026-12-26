import { expect, test } from 'bun:test';
import { openChromeTab } from '@heynixie/secrets/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createTestLockClient } from './lock/cipher/test-utils/create-test-lock-client.ts';
import { startEntryHost } from './test-utils/start-entry-host.ts';
import { startLockHost } from './test-utils/start-lock-host.ts';

test('it types a locked card into the page in Chrome, once your passkey opened it', async () => {
  const tab = await openChromeTab({
    'https://tide.example/':
      '<input data-control="E1"><input data-control="E2"><input data-control="E3"><button data-control="E9">Pay</button>',
  });

  const host = await startEntryHost({ fillPage: tab.fillPage });
  const entryID = await host.addCard();
  const client = await host.lockEntry(entryID);

  await tab.goTo('https://tide.example/');

  const paid = await host.actWithTap(client, 'fern', 'safe.pay', { entryID, shop: 'tide.example' });
  const values = await tab.readValues();
  const written = await host.readEverything();

  expect({ paid, values, hasLeaked: written.includes('4242424242424242') }).toMatchObject({
    paid: { result: { kind: 'done', value: { line: 'filled' } } },
    values: { E1: '4242424242424242', E2: '04/29', E3: '737' },
    hasLeaked: false,
  });
});

test('it types a locked password that nixie made into the page in Chrome, once your passkey opened it', async () => {
  const tab = await openChromeTab({
    'https://shed.test/':
      '<input data-control="E1" type="password"><button data-control="E9">Sign in</button>',
  });

  const host = await startLockHost({ fillPage: tab.fillPage });

  const client = createTestLockClient();

  host.live.add('fern');

  await host.setUp(client, 'fern', 'code-moss');
  await tab.goTo('https://shed.test/');

  const made = await host.you.act('safe.make', { label: 'Shed door' });

  invariant(made.kind === 'done', made.kind);

  const shown = await host.you.act('secrets.reveal', { ref: made.value.ref });

  invariant(shown.kind === 'done', shown.kind);

  await host.you.act('safe.lock', { refs: [made.value.ref] });
  await host.you.act('safe.sign-in', { refs: [made.value.ref] });

  const approval = await host.readApproval();
  const before = await tab.readValues();

  await host.actWithTap(client, 'fern', 'kernel.answer', approval);

  await waitFor(async () => {
    const values = await tab.readValues();

    expect({ before, values }).toStrictEqual({
      before: { E1: '', E9: '' },
      values: { E1: shown.value.value, E9: '' },
    });
  });
});
