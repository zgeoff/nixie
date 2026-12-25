import { expect, test } from 'bun:test';
import type { ElementTarget, GotoRequest, TypeRequest } from '@wringer/browser';
import { runGoogleConnect } from './run-google-connect.ts';

// The page of Google accounts, where nixie asks for a passkey at the first press until it holds one,
// and the page of the stand-in for Google.
function setupTest() {
  const calls: string[] = [];
  const page = { shown: 'form', hasPasskey: false, waitsFor: '' };
  const clock = { atMs: 0 };

  const snapshots: Record<string, string> = {
    form: '- textbox "Client ID"\n- button "Save the client"',
    passkey: '- button "Add a passkey"',
    ready: '- text: nixie signs you in with the client\n- button "Connect a Google account"',
    google: '- button "Allow fern@example.org"\n- button "Cancel"',
    connected: '- listitem "fern@example.org"\n- button "Connect a Google account"',
  };

  const state = { url: 'http://127.0.0.1:4000/google', title: 'nixie' };

  const goOn = (next: string): void => {
    page.shown = page.hasPasskey ? next : 'passkey';
    page.waitsFor = next;
  };

  const browser = {
    goto: (request: GotoRequest) => {
      calls.push(`goto ${request.path}`);

      return Promise.resolve(state);
    },
    snapshot: () => Promise.resolve({ ...state, snapshot: snapshots[page.shown] ?? '' }),
    type: (request: TypeRequest) => {
      calls.push(`type ${'name' in request ? request.name : 'the secret'}`);

      return Promise.resolve(state);
    },
    click: (element: ElementTarget) => {
      const name = 'name' in element ? (element.name ?? '') : '';

      calls.push(`click ${name}`);

      if (name === 'Save the client') {
        goOn('ready');
      }

      if (name === 'Add a passkey') {
        page.hasPasskey = true;
        page.shown = page.waitsFor;
      }

      if (name === 'Connect a Google account') {
        goOn('google');
      }

      if (name === 'Allow fern@example.org') {
        page.shown = 'connected';
      }

      return Promise.resolve(state);
    },
  };

  return {
    calls,
    page,
    connect: (account: string) =>
      runGoogleConnect(browser, account, {
        nowMs: () => clock.atMs,
        sleep: (durationMs) => {
          clock.atMs += durationMs;

          return Promise.resolve();
        },
      }),
  };
}

test('it sets the client, adds a passkey when asked, and allows the account', async () => {
  const ctx = setupTest();

  const connected = await ctx.connect('fern@example.org');

  expect({ connected, calls: ctx.calls }).toStrictEqual({
    connected: { account: 'fern@example.org' },
    calls: [
      'goto /google',
      'type Client ID',
      'type the secret',
      'click Save the client',
      'click Add a passkey',
      'click Connect a Google account',
      'click Allow fern@example.org',
    ],
  });
});

test('it leaves a client alone that is set', async () => {
  const ctx = setupTest();

  ctx.page.shown = 'ready';
  ctx.page.hasPasskey = true;

  await ctx.connect('fern@example.org');

  expect(ctx.calls).toStrictEqual([
    'goto /google',
    'click Connect a Google account',
    'click Allow fern@example.org',
  ]);
});

test('it fails with what the page shows when the stand-in has no such account', async () => {
  const ctx = setupTest();

  await expect(ctx.connect('reed@example.org')).rejects.toMatchObject({
    code: 'check-failed',
    message: expect.stringContaining('Allow fern@example.org'),
  });
});
