import { expect, test } from 'bun:test';
import type { ElementTarget, TypeRequest } from '@wringer/browser';
import { WringerError } from '@wringer/core';
import { runEnrolForm } from './run-enrol-form';

// The browser stands in for the run's browser driver, and `exec` for the `nixie` host CLI. Its
// errors quote the page with the fields' values, as a careless error could, and `snapshot` is what
// a later command of the journey would keep as evidence. Each hover that misses costs 10 s.
function setupTest() {
  const issuedCode = 'K7Q2M-X9P4R';
  const page = { state: 'form', code: '', device: 'Browser', accepts: true, clickFails: false };
  const clock = { nowMs: 0 };

  const render = () =>
    page.state === 'next'
      ? '- textbox "Message"\n- button "Switch on screen"'
      : `- heading "Enrol this browser"\n- textbox "Enrolment code": ${page.code}\n- textbox "Device name": ${page.device}`;

  const pageState = { url: 'http://127.0.0.1:4000/', title: 'nixie' };

  const browser = {
    type: (request: TypeRequest) => {
      const name = 'name' in request ? request.name : '';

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
      if (page.clickFails) {
        return Promise.reject(
          new WringerError('check-failed', { message: `click failed on ${render()}` }),
        );
      }

      const name = 'name' in element ? element.name : '';

      if (name === 'Enrol' && page.accepts && page.code === issuedCode) {
        page.state = 'next';
      }

      return Promise.resolve(pageState);
    },
    hover: (element: ElementTarget) => {
      const name = 'name' in element ? element.name : '';

      if (page.state === 'next') {
        return Promise.resolve(pageState);
      }

      clock.nowMs += 10_000;

      return Promise.reject(
        new WringerError('check-failed', { message: `no ${name} on ${render()}`, hint: render() }),
      );
    },
  };

  const exec = (argv: readonly string[]) =>
    Promise.resolve({
      exitCode: 0,
      stdout: argv.includes('enrol-code') ? `${issuedCode}\nIt lapses in 10 minutes.\n` : '',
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
    endpoints: { cli: '/opt/nixie/cli.ts', config: '/opt/nixie/config.json' },
    exec,
    drivers: { browser },
  };

  return {
    page,
    enrol: () => runEnrolForm(ctx, { kind: 'device', device: 'hall display' }, waitClock),
    readLaterSnapshot: render,
  };
}

test('#runEnrolForm returns the kind and the device, and no code, once the next page shows', async () => {
  const ctx = setupTest();

  const enrolled = await ctx.enrol();

  expect(enrolled).toStrictEqual({ kind: 'device', device: 'hall display' });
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

  expect(settled).toStrictEqual({
    status: 'rejected',
    reason: expect.objectContaining({
      code: 'check-failed',
      message: expect.not.stringContaining('K7Q2M-X9P4R'),
      hint: expect.not.stringContaining('K7Q2M-X9P4R'),
    }),
  });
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

  expect({ settled, later: ctx.readLaterSnapshot() }).toStrictEqual({
    settled: {
      status: 'rejected',
      reason: expect.objectContaining({ message: expect.not.stringContaining('K7Q2M-X9P4R') }),
    },
    later: expect.not.stringContaining('K7Q2M-X9P4R'),
  });
});
