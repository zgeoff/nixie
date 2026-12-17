import type { RuleBody } from '@heynixie/rules';
import { HOST_CODE_OPERATIONS, SIGN_IN_OPERATIONS } from '../start/constants.ts';
import type { NixieActors } from '../start/pick-nixie-actors.ts';

// The generic rules install writes once, naming no person: an undoable change inside nixie runs,
// one that can't be undone asks, and sign-in and the host's codes run unasked for a fresh install.
export function buildNixieStarterRules(actors: NixieActors): readonly RuleBody[] {
  const signIn = { actors: [actors.signIn.id], effects: [...SIGN_IN_OPERATIONS] };
  const hostCodes = { actors: [actors.host.id], effects: [...HOST_CODE_OPERATIONS] };

  return [
    {
      name: 'reads',
      ruling: 'allow',
      impact: { changesData: false, destinations: 'none' },
      note: 'Reading inside nixie never asks.',
    },
    {
      name: 'undoable changes inside nixie',
      ruling: 'allow',
      impact: { undoable: true, destinations: 'none' },
      note: 'A change that stays inside nixie and can be undone never asks.',
    },
    {
      name: "can't undo",
      ruling: 'ask',
      impact: { undoable: false },
      except: [signIn, hostCodes],
      note: "An action that can't be undone always asks, except signing a device in and issuing a code from the host.",
    },
    {
      name: 'sign-in',
      ruling: 'allow',
      ...signIn,
      note: 'Signing a device in never waits for a question nobody can answer yet.',
    },
    {
      name: 'host-issued codes',
      ruling: 'allow',
      ...hostCodes,
      note: 'A host command issues a code when nobody is signed in to answer, such as for the first device or after every device is lost.',
    },
  ];
}
