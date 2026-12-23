import type { InstalledUse, WiredTx, useKey } from '@heynixie/kernel';
import type { SANDBOXES_SERVICE } from './constants.ts';
import type { PersistentLife } from './life/make-persistent-sandboxes.ts';
import type { SandboxLife } from './life/types.ts';
import type { SandboxKind } from './types.ts';

// Joins a kind to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.sandboxes.attach');

export interface KindHost {
  readonly life: SandboxLife;

  // <owner>.<name>, as the notes hold it.
  readonly name: string;

  // onGone runs once the removal commits.
  readonly removeKey: (
    wired: WiredTx,
    kind: string,
    key: string,
    onGone: () => void,
  ) => Promise<void>;
}

export interface Attachable {
  readonly [attachKey]: {
    readonly kind: SandboxKind;

    // Null for a disposable kind, which keeps nothing between openings.
    readonly attach: (host: KindHost) => PersistentLife | null;
    readonly release: () => void;
  };
}

// It needs nothing of the feature's, so it fits a feature of any scope.
export interface SandboxUse extends Attachable {
  readonly service: typeof SANDBOXES_SERVICE;
  readonly [useKey]: { readonly bind: () => () => void };
}

export function readAttachable(installed: Pick<InstalledUse, 'use'>, owner: string): Attachable {
  const use: object = installed.use;

  if (!isAttachable(use)) {
    throw new TypeError(
      `${owner} lists a sandboxes use that sandboxes.persistent() or sandboxes.disposable() did not build`,
    );
  }

  return use;
}

function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
