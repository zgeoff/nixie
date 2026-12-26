import { expect, test } from 'bun:test';
import { buildPlainNetwork } from './build-plain-network.ts';
import { openWorkWeb } from './open-work-web.ts';

test('it goes to each origin it is given, and to no other', async () => {
  const network = buildPlainNetwork({ send: () => Promise.resolve(new Response('fine')) });
  const web = openWorkWeb(network, ['https://mail.test']);

  const reply = await web.fetch('https://mail.test/inbox');

  const strange = web.fetch('https://shop.test/');

  await expect(strange).rejects.toThrow('the work never named it');

  expect(reply.status).toBe(200);
});
