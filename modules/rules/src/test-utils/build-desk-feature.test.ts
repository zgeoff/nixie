import { expect, test } from 'bun:test';
import { startDeskHost } from './start-desk-host.ts';

test('it tries a mail again after the provider did not answer', async () => {
  const desk = await startDeskHost();

  await desk.writeRule({ name: 'mail', ruling: 'allow', effects: ['desk.mail'] });

  const from = await desk.addAccount();

  desk.outage.failures = 1;

  await desk.assistant.act('desk.mail', { to: 'robin@post.example', from });
  await desk.testHost.runWorker('kernel.due');

  desk.clock.advance(61_000);

  await desk.testHost.runWorker('kernel.due');

  expect(desk.tried).toStrictEqual(['robin@post.example', 'robin@post.example']);
});
