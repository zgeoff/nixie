import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerTestCleanup } from '@zgeoff/testing';
import { startShop } from './start-shop.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'verify-shop-'));

  registerTestCleanup(() => rm(folder, { recursive: true, force: true }));

  const shop = await startShop(folder);

  registerTestCleanup(shop.stop);

  const address = `127.0.0.1:${String(shop.securePort)}`;
  const tls = { ca: await Bun.file(join(folder, 'shop-cert.pem')).text() };

  return { address, tls, origin: `https://${address}` };
}

test('it serves the tide shop over HTTPS', async () => {
  const ctx = await setupTest();
  const response = await fetch(`${ctx.origin}/about`, { method: 'HEAD', tls: ctx.tls });

  expect([response.status, await response.text()]).toStrictEqual([200, '']);
});

test('it shows an upload picker that sends multipart files', async () => {
  const ctx = await setupTest();
  const response = await fetch(`${ctx.origin}/upload`, { tls: ctx.tls });

  expect([response.status, await response.text()]).toStrictEqual([
    200,
    expect.stringContaining('enctype="multipart/form-data"'),
  ]);
});

test('it receipts each uploaded file with its escaped name and byte count', async () => {
  const ctx = await setupTest();

  const body = new FormData();

  body.append('files', new File(['ebb'], 'reef<map>.txt'));
  body.append('files', new File([Uint8Array.of(0, 255)], 'gull.bin'));

  const response = await fetch(`${ctx.origin}/upload`, { method: 'POST', body, tls: ctx.tls });

  expect([response.status, await response.text()]).toStrictEqual([
    200,
    expect.stringContaining(
      '<h1>Upload received.</h1><ul><li>reef&lt;map&gt;.txt (3 bytes)</li><li>gull.bin (2 bytes)</li></ul>',
    ),
  ]);
});

test('it shows that no file arrived when the upload contains only text', async () => {
  const ctx = await setupTest();

  const body = new FormData();

  body.append('files', 'reef.txt');

  const response = await fetch(`${ctx.origin}/upload`, { method: 'POST', body, tls: ctx.tls });

  expect([response.status, await response.text()]).toStrictEqual([
    200,
    expect.stringContaining('<h1>No file received.</h1>'),
  ]);
});

test('it sends the live connection receipt over a secure WebSocket', async () => {
  const ctx = await setupTest();

  const socket = new WebSocket(`wss://${ctx.address}/live-socket`, { tls: ctx.tls });

  registerTestCleanup(() => {
    socket.close();
  });

  const receipt = Promise.withResolvers<unknown>();

  socket.addEventListener('message', (event: MessageEvent<unknown>) => {
    receipt.resolve(event.data);
  });

  socket.addEventListener('close', (event) => {
    receipt.reject(new Error(`The live connection closed with code ${String(event.code)}.`));
  });

  const message = await receipt.promise;

  expect(message).toBe('Live connection received.');
});

test.each([
  ['/password-check', '/password-check'],
  ['/partner-sign-in', 'https://tide-signin.example/form-receipt'],
])('it shows a password field on %s that posts to %s', async (path, action) => {
  const ctx = await setupTest();
  const response = await fetch(`${ctx.origin}${path}`, { tls: ctx.tls });
  const body = await response.text();

  expect([response.status, body, body]).toStrictEqual([
    200,
    expect.stringContaining(`<form action="${action}" method="post">`),
    expect.stringContaining('<label>Password <input type="password"'),
  ]);
});

test.each([
  {
    path: '/password-check',
    host: 'tide-shop.example',
    password: 'lantern-fern-47',
    message: 'Password form received.',
  },
  {
    path: '/form-receipt',
    host: 'tide-signin.example',
    password: 'lantern-fern-47',
    message: 'Partner form received.',
  },
  {
    path: '/form-receipt',
    host: 'tide-signin.example',
    password: 'water-lily-22',
    message: 'The shop did not take that.',
  },
])('it answers a submission to $path with "$message"', async (row) => {
  const ctx = await setupTest();

  const response = await fetch(`${ctx.origin}${row.path}`, {
    method: 'POST',
    headers: { host: row.host },
    body: new URLSearchParams({ username: 'reed', password: row.password }),
    tls: ctx.tls,
  });

  expect([response.status, await response.text()]).toStrictEqual([
    200,
    `<!doctype html><html lang="en"><body><title>Sign-in result</title><h1>${row.message}</h1></body></html>`,
  ]);
});

test('it serves the partner receipt only on the partner host', async () => {
  const ctx = await setupTest();

  const response = await fetch(`${ctx.origin}/form-receipt`, {
    method: 'POST',
    headers: { host: 'tide-shop.example' },
    body: new URLSearchParams({ username: 'reed', password: 'lantern-fern-47' }),
    tls: ctx.tls,
  });

  expect(response.status).toBe(404);
});
