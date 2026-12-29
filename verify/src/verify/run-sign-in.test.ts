import { expect, test } from 'bun:test';
import type { ElementTarget, GotoRequest, TypeRequest } from '@wringer/browser';
import type { HttpClient } from '@wringer/http';
import { runSignIn } from './run-sign-in.ts';

// Only a click on Enrol with the issued code and the device name typed signs the browser in. The
// page shows the conversation, and nixie lists the device, from the first hover after that click.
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

      const initial = page.state === 'signed-in' ? conversationSnapshot : formSnapshot;

      const shown =
        page.state === 'permissions' ? '- heading "Device permissions" [level=1]' : initial;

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
    hover: (element: ElementTarget) => {
      calls.push(`hover ${'name' in element ? element.name : ''}`);

      if (page.state === 'enrolling') {
        page.state = 'signed-in';

        return Promise.reject(new Error('the page offers no passkey'));
      }

      return Promise.resolve(pageState);
    },
    click: (element: ElementTarget) => {
      const name = 'name' in element ? element.name : '';

      calls.push(`click ${name}`);

      if (name === 'Continue') {
        page.state = 'signed-in';
      }

      if (name === 'Enrol' && page.code === 'K7Q2M-X9P4R' && page.device !== '') {
        page.state = 'enrolling';
      }

      return Promise.resolve(pageState);
    },
  };

  const exec = (argv: readonly string[]) => {
    calls.push(`nixie ${argv.at(-1) ?? ''}`);

    const stdout = 'enrolment code K7Q2M-X9P4R, works once until 2026-03-04T10:15:00.000Z\n';

    return Promise.resolve({ exitCode: 0, stdout, stderr: '' });
  };

  const http: HttpClient = {
    request: (request) => {
      calls.push(`${request.method} ${request.path}`);

      const devices = page.state === 'signed-in' ? [{ name: page.device }] : [];

      return Promise.resolve({ status: 200, headers: {}, body: '', json: { devices } });
    },
  };

  const ctx = {
    target: 'local',
    endpoints: { cli: '/opt/nixie/cli.ts', db: '/var/lib/nixie/nixie.db' },
    exec,
    drivers: { browser, http },
  };

  return {
    calls,
    page,
    run: ctx,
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
      'type Device name=hallway tablet',
      'type Enrolment code=K7Q2M-X9P4R',
      'click Enrol',
      'hover Not now',
      'hover Continue',
      'click Continue',
      'hover Message',
      'snapshot',
      'POST /control/devices',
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
      'type Device name=hallway tablet',
      'type Enrolment code=K7Q2M-X9P4R',
      'click Enrol',
      'hover Not now',
      'hover Continue',
      'click Continue',
      'hover Message',
      'snapshot',
      'POST /control/devices',
    ],
  });
});

test('#runSignIn enrols nothing on a preview, which signs the browser in by itself', async () => {
  const ctx = setupTest();

  ctx.run.target = 'preview';
  ctx.page.state = 'signed-in';

  const signedIn = await ctx.signIn(false);

  expect({ signedIn, calls: ctx.calls }).toStrictEqual({
    signedIn: { enrolled: false, device: null },
    calls: ['goto /', 'snapshot'],
  });
});

test('it continues past device permissions on a newly signed-in preview', async () => {
  const ctx = setupTest();

  ctx.page.state = 'permissions';

  await runSignIn({ ...ctx.run, target: 'preview' }, { device: 'Greenhouse', reset: false });

  expect(ctx.calls).toStrictEqual(['goto /', 'snapshot', 'click Continue', 'snapshot']);
});
