import { useKey } from '@heynixie/kernel';
import type { Scope, ServiceUse, UseBinding } from '@heynixie/kernel';
import { attachKey } from '../attach-key.ts';
import type { Attachable } from '../attach-key.ts';
import { THREADS_SERVICE } from '../constants.ts';
import { createAttachment } from '../create-attachment.ts';
import { waitsKey } from './offers-key.ts';
import type { Waiting } from './offers-key.ts';
import type { Waits, WaitsOptions } from './types.ts';

// A feature's waits for triggers of any other. List the result in the feature's uses.
export function waits<S extends Scope>(
  options: WaitsOptions<S>,
): Waits & ServiceUse<typeof THREADS_SERVICE, S> & Attachable & Waiting<S> {
  const attachment = createAttachment<UseBinding<S>>();
  const feature = () => attachment.readBinding().feature;
  const ports = () => attachment.readPorts().triggers;

  return {
    service: THREADS_SERVICE,
    set: (wired, wait) => ports().setWait(wired, feature(), wait),
    check: (wired, wait) => ports().checkWait(wired, wait),
    stop: (wired, key) => ports().stopWait(wired, feature(), key),
    read: (wired, key) => ports().readWait(wired, feature(), key),
    [useKey]: { bind: attachment.bind },
    [attachKey]: { attach: attachment.attach, types: {} },
    [waitsKey]: { options, readBinding: attachment.readBinding },
  };
}
