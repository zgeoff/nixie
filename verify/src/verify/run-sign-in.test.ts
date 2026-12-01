import { expect, test } from 'bun:test';
import type { ElementTarget, GotoRequest, TypeRequest } from '@wringer/browser';
import { runSignIn } from './run-sign-in';

// The browser and the host stand in for the run's browser driver and the `nixie` host CLI: each
// records its calls, and the browser shows the enrol form until a click signs it in.
function setupTest() {
  const calls: string[] = [];
  const page = { signedIn: false };

  const snapshotOf = () => ({
    url: 'http://127.0.0.1:4000/',
    title: 'nixie',
    snapshot: page.signedIn
      ? '- textbox "Message" [ref=e9]'
      : '- heading "Enrol this browser" [level=1] [ref=e2]',
  });

  const pageState = { url: 'http://127.0.0.1:4000/', title: 'nixie' };

  const browser = {
    reset: () => {
      calls.push('reset');

      page.signedIn = false;

      return Promise.resolve({ url: 'about:blank', title: '' });
    },
    goto: (request: GotoRequest) => {
      calls.push(`goto ${request.path}`);

      return Promise.resolve(pageState);
    },
    snapshot: () => Promise.resolve(snapshotOf()),
    type: (request: TypeRequest) => {
      calls.push(`type ${'name' in request ? request.name : ''}=${request.value}`);

      return Promise.resolve(pageState);
    },
    click: (element: ElementTarget) => {
      calls.push(`click ${'name' in element ? element.name : ''}`);

      page.signedIn = true;

      return Promise.resolve(pageState);
    },
  };

  const exec = (argv: readonly string[]) => {
    const command = argv[2] ?? '';

    calls.push(`nixie ${command}`);

    const stdout =
      command === 'enrol-code'
        ? 'K7Q2M-X9P4R\nIt lapses in 10 minutes.\n'
        : JSON.stringify([
            {
              deviceName: 'hallway tablet',
              createdAt: '2026-11-30T09:00:00.000Z',
              lastUsedAt: '2026-11-30T09:00:00.000Z',
            },
          ]);

    return Promise.resolve({ exitCode: 0, stdout, stderr: '' });
  };

  const ctx = {
    target: 'local',
    endpoints: { cli: '/opt/nixie/cli.ts', config: '/opt/nixie/config.json' },
    exec,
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
      'nixie enrol-code',
      'type Enrolment code=K7Q2M-X9P4R',
      'type Device name=hallway tablet',
      'click Enrol',
      'nixie sessions',
    ],
  });
});

test('#runSignIn keeps the session of a browser that is signed in', async () => {
  const ctx = setupTest();

  ctx.page.signedIn = true;

  const signedIn = await ctx.signIn(false);

  expect({ signedIn, calls: ctx.calls }).toStrictEqual({
    signedIn: { enrolled: false, device: null },
    calls: ['goto /'],
  });
});

test('#runSignIn clears a signed-in browser first when asked to reset, then enrols it', async () => {
  const ctx = setupTest();

  ctx.page.signedIn = true;

  const signedIn = await ctx.signIn(true);

  expect({ signedIn, calls: ctx.calls }).toStrictEqual({
    signedIn: { enrolled: true, device: 'hallway tablet' },
    calls: [
      'reset',
      'goto /',
      'nixie enrol-code',
      'type Enrolment code=K7Q2M-X9P4R',
      'type Device name=hallway tablet',
      'click Enrol',
      'nixie sessions',
    ],
  });
});
