import { expect, test } from 'bun:test';
import type { ElementTarget, GotoRequest, TypeRequest } from '@wringer/browser';
import type { DriveContext } from '@wringer/core';
import { runSignIn } from './run-sign-in';

type CollectedSecret = Parameters<DriveContext['secrets']['add']>[0];

// The browser stands in for the run's browser driver, and `exec` for the `nixie` host CLI. Only a
// click on Enrol with the issued code and the device name typed signs the browser in, and the page
// shows the conversation, and nixie lists the session, only on the snapshot after that click.
function setupTest() {
  const calls: string[] = [];
  const page = { state: 'form', code: '', device: '' };
  const formSnapshot = '- heading "Enrol this browser" [level=1] [ref=e2]';
  const conversationSnapshot = '- textbox "Message" [ref=e9]\n- button "Send" [ref=e10]';
  const pageState = { url: 'http://127.0.0.1:4000/', title: 'nixie' };

  const browser = {
    reset: () => {
      calls.push('reset');

      page.state = 'form';

      return Promise.resolve({ url: 'about:blank', title: '' });
    },
    goto: (request: GotoRequest) => {
      calls.push(`goto ${request.path}`);

      return Promise.resolve(pageState);
    },
    snapshot: () => {
      calls.push('snapshot');

      const shown = page.state === 'signed-in' ? conversationSnapshot : formSnapshot;

      if (page.state === 'enrolling') {
        page.state = 'signed-in';
      }

      return Promise.resolve({ ...pageState, snapshot: shown });
    },
    type: (request: TypeRequest) => {
      const name = 'name' in request ? request.name : '';

      calls.push(`type ${name}=${request.value}`);

      if (name === 'Enrolment code') {
        page.code = request.value;
      }

      if (name === 'Device name') {
        page.device = request.value;
      }

      return Promise.resolve(pageState);
    },
    click: (element: ElementTarget) => {
      const name = 'name' in element ? element.name : '';

      calls.push(`click ${name}`);

      if (name === 'Enrol' && page.code === 'K7Q2M-X9P4R' && page.device !== '') {
        page.state = 'enrolling';
      }

      return Promise.resolve(pageState);
    },
  };

  const exec = (argv: readonly string[]) => {
    const command = argv[2] ?? '';

    calls.push(`nixie ${command}`);

    const sessions =
      page.state === 'signed-in'
        ? [
            {
              deviceName: page.device,
              createdAt: '2026-11-30T09:00:00.000Z',
              lastUsedAt: '2026-11-30T09:00:00.000Z',
            },
          ]
        : [];

    const stdout =
      command === 'enrol-code'
        ? 'K7Q2M-X9P4R\nIt lapses in 10 minutes.\n'
        : JSON.stringify(sessions);

    return Promise.resolve({ exitCode: 0, stdout, stderr: '' });
  };

  const secrets = {
    add: (secret: CollectedSecret) => {
      calls.push(`secret ${secret.name}=${secret.value}`);
    },
  };

  const ctx = {
    target: 'local',
    endpoints: { cli: '/opt/nixie/cli.ts', config: '/opt/nixie/config.json' },
    exec,
    secrets,
    drivers: { browser },
  };

  return {
    calls,
    page,
    signIn: (reset: boolean) => runSignIn(ctx, { device: 'hallway tablet', reset }),
  };
}

test('#runSignIn enrols a browser with no session through the enrol form', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn(false);

  expect({ signedIn, calls: ctx.calls }).toStrictEqual({
    signedIn: { enrolled: true, device: 'hallway tablet' },
    calls: [
      'goto /',
      'snapshot',
      'nixie enrol-code',
      'secret enrol-code=K7Q2M-X9P4R',
      'type Enrolment code=K7Q2M-X9P4R',
      'type Device name=hallway tablet',
      'click Enrol',
      'snapshot',
      'snapshot',
      'nixie sessions',
    ],
  });
});

test('#runSignIn keeps the session of a browser that is signed in', async () => {
  const ctx = setupTest();

  ctx.page.state = 'signed-in';

  const signedIn = await ctx.signIn(false);

  expect({ signedIn, calls: ctx.calls }).toStrictEqual({
    signedIn: { enrolled: false, device: null },
    calls: ['goto /', 'snapshot'],
  });
});

test('#runSignIn clears a signed-in browser first when asked to reset, then enrols it', async () => {
  const ctx = setupTest();

  ctx.page.state = 'signed-in';

  const signedIn = await ctx.signIn(true);

  expect({ signedIn, calls: ctx.calls }).toStrictEqual({
    signedIn: { enrolled: true, device: 'hallway tablet' },
    calls: [
      'reset',
      'goto /',
      'snapshot',
      'nixie enrol-code',
      'secret enrol-code=K7Q2M-X9P4R',
      'type Enrolment code=K7Q2M-X9P4R',
      'type Device name=hallway tablet',
      'click Enrol',
      'snapshot',
      'snapshot',
      'nixie sessions',
    ],
  });
});
