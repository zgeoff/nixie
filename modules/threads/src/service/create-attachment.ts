import type { ThreadsPorts } from './attach-key.ts';

export interface Attachment<Binding> {
  readonly bind: (binding: Binding) => () => void;
  readonly attach: (ports: ThreadsPorts) => () => void;
  readonly getBinding: () => Binding;
  readonly getPorts: () => ThreadsPorts;
}

const NOT_INSTALLED =
  "this threads use is not installed: list it in the feature's uses, and turn on threads.create() in the plan";

// Holds what a running host gives a use: the feature it runs as, and the service's ports.
export function createAttachment<Binding extends object>(): Attachment<Binding> {
  let binding: Binding | null = null;
  let ports: ThreadsPorts | null = null;

  return {
    bind: (next) => {
      binding = next;

      return () => {
        binding = null;
      };
    },
    attach: (next) => {
      ports = next;

      return () => {
        ports = null;
      };
    },
    getBinding: () => {
      if (binding === null) {
        throw new Error(NOT_INSTALLED);
      }

      return binding;
    },
    getPorts: () => {
      if (ports === null) {
        throw new Error(NOT_INSTALLED);
      }

      return ports;
    },
  };
}
