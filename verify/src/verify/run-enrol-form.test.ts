import { expect, test } from 'bun:test';
import type { ElementTarget, TypeRequest } from '@wringer/browser';
import { WringerError } from '@wringer/core';
import { runEnrolForm } from './run-enrol-form.ts';

// The browser stands in for the run's browser driver, and `exec` for the `nixie` host CLI. Its
// errors quote the page with the fields' values, as a careless error could, and `snapshot` is what
// a later command of the check would keep as evidence. Each hover that misses costs 10 s.
function setupTest() {
  const issuedCode = 'K7Q2M-X9P4R';

  const page = {
    state: 'form',
    code: '',
    device: 'Browser',
    accepts: true,
    offersPasskey: false,
    clickFails: false,
    isPastDeadline: false,
    deadlinePassesOnClick: false,
  };

  const clock = { nowMs: 0 };

  const render = () =>
    page.state === 'next'
      ? '- textbox "Message"\n- button "Send"'
      : `- heading "Enrol this browser"\n- textbox "Enrolment code": ${page.code}\n- textbox "Device name": ${page.device}`;

  const pageState = { url: 'http://127.0.0.1:4000/', title: 'nixie' };

  const browser = {
    type: (request: TypeRequest) => {
      const name = 'name' in request ? request.name : '';

      if (page.isPastDeadline) {
        return Promise.reject(new WringerError('timeout', { message: 'the command ran too long' }));
      }

      if (page.state !== 'form') {
        return Promise.reject(
          new WringerError('check-failed', { message: `no ${name} on the page` }),
        );
      }

      if (name === 'Enrolment code') {
        page.code = request.value;
      }

      if (name === 'Device name') {
        page.device = request.value;
      }

      return Promise.resolve(pageState);
    },
    click: (element: ElementTarget) => {
      if (page.deadlinePassesOnClick) {
        page.isPastDeadline = true;

        return Promise.reject(new WringerError('timeout', { message: 'the command ran too long' }));
      }

      if (page.clickFails) {
        return Promise.reject(
          new WringerError('check-failed', { message: `click failed on ${render()}` }),
        );
      }

      const name = 'name' in element ? element.name : '';

      if (name === 'Enrol' && page.accepts && page.code === issuedCode) {
        page.state = page.offersPasskey ? 'offer' : 'permissions';
      }

      if (name === 'Not now' && page.state === 'offer') {
        page.state = 'permissions';
      }

      if (name === 'Continue' && page.state === 'permissions') {
        page.state = 'next';
      }

      return Promise.resolve(pageState);
    },
    hover: (element: ElementTarget) => {
      const name = 'name' in element ? element.name : '';

      const isShown =
        (page.state === 'offer' && name === 'Not now') ||
        (page.state === 'permissions' && name === 'Continue') ||
        (page.state === 'next' && name === 'Message');

      if (page.state !== 'form' && isShown) {
        return Promise.resolve(pageState);
      }

      clock.nowMs += 10_000;

      return Promise.reject(
        new WringerError('check-failed', { message: `no ${name} on ${render()}`, hint: render() }),
      );
    },
  };

  const runBrowserReset = () => {
    page.state = 'blank';
    page.code = '';

    return Promise.resolve();
  };

  const exec = (argv: readonly string[]) =>
    Promise.resolve({
      exitCode: 0,
      stdout: argv.includes('enrol-code')
        ? `enrolment code ${issuedCode}, works once until 2026-03-04T10:15:00.000Z\n`
        : '',
      stderr: '',
    });

  const waitClock = {
    nowMs: () => clock.nowMs,
    sleep: (durationMs: number) => {
      clock.nowMs += durationMs;

      return Promise.resolve();
    },
  };

  const ctx = {
    target: 'local',
    endpoints: { cli: '/opt/nixie/cli.ts', db: '/var/lib/nixie/nixie.db' },
    exec,
    drivers: { browser },
  };

  return {
    page,
    enrol: () =>
      runEnrolForm(ctx, { device: 'hall display' }, { clock: waitClock, runBrowserReset }),
    readLaterSnapshot: render,
  };
}

test('#runEnrolForm returns the device, and no code, once the next page shows', async () => {
  const ctx = setupTest();

  const enrolled = await ctx.enrol();

  expect(enrolled).toStrictEqual({ device: 'hall display' });
});

test('#runEnrolForm leaves the passkey that nixie offers, to reach the next page', async () => {
  const ctx = setupTest();

  ctx.page.offersPasskey = true;

  await ctx.enrol();

  expect(ctx.readLaterSnapshot()).toContain('textbox "Message"');
});

test('#runEnrolForm leaves no code on the page for a later snapshot once it enrols', async () => {
  const ctx = setupTest();

  await ctx.enrol();

  expect(ctx.readLaterSnapshot()).not.toContain('K7Q2M-X9P4R');
});

test('#runEnrolForm keeps the code out of its error when the form refuses the code', async () => {
  const ctx = setupTest();

  ctx.page.accepts = false;

  const [settled] = await Promise.allSettled([ctx.enrol()]);

  const shown = Bun.inspect(settled);

  expect({
    status: settled.status,
    checkFailed: shown.includes('check-failed'),
    showsCode: shown.includes('K7Q2M-X9P4R'),
  }).toStrictEqual({ status: 'rejected', checkFailed: true, showsCode: false });
});

test('#runEnrolForm clears the code field when the form refuses the code', async () => {
  const ctx = setupTest();

  ctx.page.accepts = false;

  await Promise.allSettled([ctx.enrol()]);

  expect(ctx.readLaterSnapshot()).not.toContain('K7Q2M-X9P4R');
});

test('#runEnrolForm clears the code field and keeps it out of its error when the click fails after the fill', async () => {
  const ctx = setupTest();

  ctx.page.clickFails = true;

  const [settled] = await Promise.allSettled([ctx.enrol()]);

  expect({
    status: settled.status,
    errorShowsCode: Bun.inspect(settled).includes('K7Q2M-X9P4R'),
    pageShowsCode: ctx.readLaterSnapshot().includes('K7Q2M-X9P4R'),
  }).toStrictEqual({ status: 'rejected', errorShowsCode: false, pageShowsCode: false });
});

test('#runEnrolForm leaves no code on the page when the command passes its deadline after the fill', async () => {
  const ctx = setupTest();

  ctx.page.deadlinePassesOnClick = true;

  const [settled] = await Promise.allSettled([ctx.enrol()]);

  expect({
    status: settled.status,
    pageShowsCode: ctx.readLaterSnapshot().includes('K7Q2M-X9P4R'),
  }).toStrictEqual({ status: 'rejected', pageShowsCode: false });
});
