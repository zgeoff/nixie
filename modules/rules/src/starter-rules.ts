import type { RuleBody } from './types.ts';

// The generic rules a standard distribution seeds at first start. They name no person: reads and
// changes that stay inside nixie and can be undone run, an action that can't be undone asks, and
// anything else asks because no rule allows it.
export const STARTER_RULES: readonly RuleBody[] = [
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
    except: [
      { actors: ['system/sign-in'], effects: ['devices.enrol', 'devices.check'] },
      {
        actors: ['system/host'],
        effects: ['devices.issue-operator-code'],
      },
    ],
    note: "An action that can't be undone always asks, except signing a device in and issuing a code from the host.",
  },
  {
    name: 'sign-in',
    ruling: 'allow',
    actors: ['system/sign-in'],
    effects: ['devices.enrol', 'devices.check'],
    note: 'Signing a device in never waits for a question nobody can answer yet.',
  },
  {
    name: 'host-issued codes',
    ruling: 'allow',
    actors: ['system/host'],
    effects: ['devices.issue-operator-code'],
    note: 'A host command issues a code when nobody is signed in to answer, such as for the first device or after every device is lost.',
  },
];
