import type { InstalledUse, JsonValue, WiredRead, WiredTx } from '@heynixie/kernel';
import type { PickedWake } from './rules/pick-wakes.ts';
import type { LiveRule } from './rules/read-live-rules.ts';
import type { NewWakeRule, News, SetWakeRule } from './types.ts';

// Joins a use to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.wakes.attach');

export interface WakesPorts {
  readonly set: (
    wired: WiredTx,
    source: string,
    rule: NewWakeRule<JsonValue>,
  ) => Promise<SetWakeRule>;
  readonly cancel: (wired: WiredTx, source: string, ruleID: string) => Promise<boolean>;
  readonly readRules: (wired: WiredRead, source: string) => Promise<readonly LiveRule[]>;
  readonly resolveWakes: (
    wired: WiredTx,
    source: string,
    news: News<JsonValue>,
  ) => Promise<readonly PickedWake[]>;
}

export interface Attachable {
  readonly [attachKey]: (ports: WakesPorts) => () => void;
}

export function readAttachable(installed: InstalledUse): Attachable {
  const use: object = installed.use;

  if (!isAttachable(use)) {
    throw new TypeError(`${installed.feature} lists a wakes use that wakeRules() did not build`);
  }

  return use;
}

function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
