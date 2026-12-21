import type { UntypedCapability } from '@heynixie/kernel';
import invariant from 'tiny-invariant';

// A capability the host can make only once its services have started. Before then a call comes back
// stopped with nothing begun and the list is empty, as every call made before start does; anything
// else is a wiring defect.
export function makeBoundCapability(read: () => UntypedCapability | null): UntypedCapability {
  const bound = (): UntypedCapability => {
    const capability = read();

    invariant(capability !== null, 'the assistant capability was used before the host started');

    return capability;
  };

  const readFoundAction = (name: string, once: string) =>
    read()?.findAction(name, once) ??
    Promise.resolve({ kind: 'stopped', hasBegun: false } as const);

  return {
    get actor() {
      return bound().actor;
    },
    get cause() {
      return bound().cause;
    },
    get reach() {
      return bound().reach;
    },
    get onlyUses() {
      return bound().onlyUses;
    },
    get stopped() {
      return bound().stopped;
    },
    actUnchecked: (name, input, options) =>
      read()?.actUnchecked(name, input, options) ??
      Promise.resolve({ kind: 'stopped', hasBegun: false }),
    digest: (name, input) => bound().digest(name, input),
    list: () => read()?.list() ?? [],
    isResultKept: (name) => bound().isResultKept(name),
    findAction: readFoundAction,
    narrowUnchecked: (reach, cause, onlyUses) => bound().narrowUnchecked(reach, cause, onlyUses),
    follow: (afterSeq, signal) => bound().follow(afterSeq, signal),
  };
}
