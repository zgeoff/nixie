import type { InstalledUse } from '@heynixie/kernel';
import type { DueHandler, Timers } from '../types.ts';

// The service key, which is also the owner of the timers' tables and events.
export const TIMERS_SERVICE = 'timers';

// Joins a use to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.timers.attach');

export interface Attachable {
  readonly [attachKey]: {
    readonly handler: DueHandler;
    readonly attach: (ports: Timers) => () => void;
  };
}

export function readAttachable(installed: InstalledUse): Attachable {
  const use: object = installed.use;

  if (!isAttachable(use)) {
    throw new TypeError(`${installed.feature} names a timers use that timers.use() did not build`);
  }

  return use;
}

function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
