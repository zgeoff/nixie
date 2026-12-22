import { expect, onTestFinished, test } from 'bun:test';
import type { IncomingMessage } from 'node:http';
import { Agent as HTTPAgent, request as requestHTTP } from 'node:http';
import { Agent, request } from 'node:https';
import { connect } from 'node:tls';
import { startTestSite } from './start-test-site';

test('it answers HTTPS for its names and records each request', async () => {
  const site = await startTestSite({
    names: ['site.test'],
    respond: () => new Response('hello'),
  });

  const response = Promise.withResolvers<IncomingMessage>();

  request(
    {
      host: '127.0.0.1',
      port: site.port,
      path: '/page',
      servername: 'site.test',
      headers: { host: 'site.test' },
      ca: site.ca,
      agent: new Agent({ proxyEnv: {} }),
    },
    response.resolve,
  )
    .on('error', response.reject)
    .end();

  const answer = await response.promise;
  const chunks = await answer.toArray();

  expect(Buffer.concat(chunks).toString()).toBe('hello');
  expect(site.requests).toMatchObject([{ url: 'https://site.test/page' }]);
});

test('it answers plain HTTP when its scheme is http', async () => {
  const site = await startTestSite({
    names: ['site.test'],
    scheme: 'http',
    respond: () => new Response('plain hello'),
  });

  const response = Promise.withResolvers<IncomingMessage>();

  requestHTTP(
    {
      host: '127.0.0.1',
      port: site.port,
      path: '/page',
      headers: { host: 'site.test' },
      agent: new HTTPAgent({ proxyEnv: {} }),
    },
    response.resolve,
  )
    .on('error', response.reject)
    .end();

  const answer = await response.promise;
  const chunks = await answer.toArray();

  expect(Buffer.concat(chunks).toString()).toBe('plain hello');

  expect(site.requests).toStrictEqual([
    { url: 'http://site.test/page', headers: expect.objectContaining({ host: 'site.test' }) },
  ]);
});

test('it stops the site when the test finishes', async () => {
  const site = await startTestSite({ names: ['site.test'], respond: () => new Response('hello') });

  onTestFinished(async () => {
    const socket = connect({ host: '127.0.0.1', port: site.port, ca: site.ca });
    const failed = Promise.withResolvers<boolean>();

    socket.on('error', () => {
      failed.resolve(true);
    });

    socket.on('secureConnect', () => {
      socket.destroy();
      failed.resolve(false);
    });

    await expect(failed.promise).resolves.toBeTrue();
  });
});

test('it upgrades a WebSocket request and records the socket and its messages', async () => {
  const site = await startTestSite({
    names: ['site.test'],
    respond: () => new Response('hello'),
    socket: {
      onMessage: (connection, text) => {
        connection.send(`echo ${text}`);
      },
    },
  });

  const socket = new WebSocket(`wss://127.0.0.1:${String(site.port)}/live`, {
    headers: { 'x-test': 'one' },
    tls: { ca: site.ca, rejectUnauthorized: false },
  });

  const echoed = Promise.withResolvers<string>();

  socket.addEventListener('open', () => {
    socket.send('hi');
  });

  socket.addEventListener('message', (event) => {
    echoed.resolve(String(event.data));
    socket.close();
  });

  const echo = await echoed.promise;

  expect(echo).toBe('echo hi');

  expect(site.connections).toMatchObject([
    { url: `https://127.0.0.1:${String(site.port)}/live`, received: ['hi'] },
  ]);

  expect(site.connections[0]?.headers['x-test']).toBe('one');
});
