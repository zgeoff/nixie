import { expect, test } from 'bun:test';
import { createNetworkPass } from '@heynixie/kernel/test-utils';
import { buildPlainNetwork } from './build-plain-network.ts';

test('it hands on a request to a place on the pass, and no other', async () => {
  const sent: string[] = [];

  const network = buildPlainNetwork({
    send: (url) => {
      sent.push(url);

      return Promise.resolve(new Response('fine'));
    },
  });

  const opened = createNetworkPass(
    [{ origin: 'https://mail.test', within: null }],
    new AbortController().signal,
  );

  await network.fetch(opened.pass, 'https://mail.test/inbox');

  const strange = network.fetch(opened.pass, 'https://shop.test/');

  await expect(strange).rejects.toThrow('the work never named it');

  expect(sent).toStrictEqual(['https://mail.test/inbox']);
});
