import { isDeepStrictEqual } from 'node:util';
import type { OutgoingRequest } from '../fetch/find-binding-refusal.ts';
import { pickBinding } from '../fetch/pick-binding.ts';
import type { PickedBinding } from '../fetch/pick-binding.ts';
import type { Binding, Sites } from '../types.ts';
import { pickUseBinding } from './pick-use-binding.ts';
import type { SecretUse, WayOut } from './types.ts';

interface BindingWatch {
  readonly pick: (
    use: Pick<SecretUse, 'grant' | 'sites'>,
    out: Pick<WayOut, 'mayGoPlain'>,
    outgoing: OutgoingRequest,
  ) => PickedBinding;

  // Whether the secret would still go out the same way once its sites are these.
  readonly mayGoOn: (sites: Sites) => boolean;
}

// Follows one request from before its secret's sites are read. Once a binding is picked, the request
// goes on only while the new sites would pick one that places the secret the same way.
export function createBindingWatch(asked: OutgoingRequest | null): BindingWatch {
  let latest: Sites | null = null;
  let gone: { readonly outgoing: OutgoingRequest; readonly binding: Binding } | null = null;

  return {
    pick: (use, out, outgoing) => {
      // The sites may have changed after they were read for this request.
      const current = latest === null ? use : { ...use, sites: latest };
      const picked = pickUseBinding(current, out, outgoing);

      if (picked.kind === 'fits') {
        gone = { outgoing, binding: picked.binding };
      }

      return picked;
    },
    mayGoOn: (sites) => {
      latest = sites;

      const outgoing = gone?.outgoing ?? asked;

      if (outgoing === null) {
        return false;
      }

      const next = pickBinding(sites, outgoing);

      return (
        next.kind === 'fits' &&
        (gone === null || isDeepStrictEqual(next.binding.placement, gone.binding.placement))
      );
    },
  };
}
