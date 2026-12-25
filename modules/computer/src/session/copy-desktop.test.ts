import { expect, test } from 'bun:test';
import type { Guest } from '@heynixie/sandbox';
import { systemClock } from '@zgeoff/std';
import { createFakeDesktop } from '../test-utils/create-fake-desktop.ts';
import { copyDesktop } from './copy-desktop.ts';

async function setupTest() {
  const desktop = await createFakeDesktop();

  const spec = {
    image: 'computer',
    network: 'public' as const,
    limits: { vcpus: 1, memoryMiB: 1, diskMiB: 1 },
  };

  const steps: string[] = [];

  const withSteps = (guest: Guest, name: string): Guest => ({
    ...guest,
    exec: (command) => {
      const folder = command.argv.find((arg) => arg.startsWith('home/'));
      const skips = command.argv.filter((arg) => arg.startsWith('Default/')).length;

      steps.push(`${name} ${String(folder)}, less ${String(skips)}`);

      return guest.exec(command);
    },
  });

  const from = await desktop.runtime.create('old', spec, null);
  const to = await desktop.runtime.create('new', spec, null);

  const plan = {
    pageChecks: {
      findRequestRefusal: () => null,
      findTabRefusal: () => null,
      findPictureRefusal: () => null,
    },
    sleep: systemClock.sleep,
    timeZone: () => 'Europe/Lisbon',
    locale: null,
  };

  return {
    desktop,
    steps,
    copy: () => copyDesktop(plan, withSteps(from, 'old'), withSteps(to, 'new')),
  };
}

test('it ends the old guest before it copies the profile and the files', async () => {
  const ctx = await setupTest();

  const stepsAtEnd: number[] = [];

  ctx.desktop.reply = (ask) => {
    if (ask.kind === 'end') {
      stepsAtEnd.push(ctx.steps.length);
    }

    return null;
  };

  await ctx.copy();

  expect(stepsAtEnd).toStrictEqual([0]);

  expect(ctx.steps).toStrictEqual([
    'old home/computer/profile, less 5',
    'new home/computer/profile, less 0',
    'old home/computer/files, less 0',
    'new home/computer/files, less 0',
  ]);
});

test('it copies nothing when the old guest does not end', async () => {
  const ctx = await setupTest();

  ctx.desktop.reply = (ask) => {
    if (ask.kind === 'end') {
      ctx.desktop.end();
    }

    return new Promise(() => {});
  };

  await expect(ctx.copy()).rejects.toThrow();

  expect(ctx.steps).toBeEmpty();
});
