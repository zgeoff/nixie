import { ignoreRejection, isRecord } from '@zgeoff/std';
import type { Page } from 'playwright-core';
import { evaluateIsolated } from './evaluate-isolated.ts';
import { readWithin } from './read-within.ts';

// Whether a page is the one that its browser window shows. The browser says so itself, so nothing
// that a page holds or runs can change the answer. A page that doesn't answer counts as not shown.
export async function probeTabShown(page: Page): Promise<boolean> {
  // Playwright's focus emulation makes Chromium report every tab as visible, and only the session
  // that turned it on can turn it off. Playwright gives that session out nowhere.
  const session = getDriverSession(page);

  ignoreRejection(setFocusEmulation(session, false), 'the page closed, so it is not shown');

  // Chromium takes the messages of one browser in order, so this reads the page after the change
  const visibility = await readWithin(evaluateIsolated(page, 'document.visibilityState'));

  ignoreRejection(setFocusEmulation(session, true), 'the page closed');

  return visibility === 'visible';
}

interface DriverSession {
  readonly owner: unknown;
  readonly send: (...args: readonly unknown[]) => unknown;
}

function getDriverSession(page: Page): DriverSession {
  const connection: unknown = Reflect.get(page, '_connection');
  const toImpl = isRecord(connection) ? connection['toImpl'] : undefined;

  const owner = isFunction(toImpl)
    ? findPath(toImpl(page), ['delegate', '_mainFrameSession', '_client'])
    : undefined;

  const send = isRecord(owner) ? owner['send'] : undefined;

  if (!isFunction(send)) {
    throw new Error("the browser's driver keeps its session somewhere else");
  }

  return { owner, send };
}

function isFunction(value: unknown): value is (...args: readonly unknown[]) => unknown {
  return typeof value === 'function';
}

function findPath(value: unknown, names: readonly string[]): unknown {
  return names.reduce<unknown>((at, name) => (isRecord(at) ? at[name] : undefined), value);
}

async function setFocusEmulation(session: DriverSession, enabled: boolean): Promise<void> {
  await Reflect.apply(session.send, session.owner, [
    'Emulation.setFocusEmulationEnabled',
    { enabled },
  ]);
}
