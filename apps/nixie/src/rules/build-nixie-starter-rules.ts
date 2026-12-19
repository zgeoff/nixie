import type { RuleBody } from '@heynixie/rules';
import type { NixieActors } from '../start/pick-nixie-actors.ts';

// The generic rules install writes once, naming no person: an undoable change inside nixie runs, and
// so do the few that v1 allowed by name. Anything else asks because no rule allows it, so the user
// can allow it from its card. Sign-in and the host's codes run unasked for a fresh install.
export function buildNixieBaseRules(actors: NixieActors): readonly RuleBody[] {
  const signIn = { actors: [actors.signIn.id], effects: ['devices.enrol', 'devices.check'] };
  const hostCodes = { actors: [actors.host.id], effects: ['devices.issue-operator-code'] };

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

// What a new nixie also starts with. An import leaves these out, because the user's own v1 rules decide.
export function buildNixieStarterRules(actors: NixieActors): readonly RuleBody[] {
  return [
    ...buildNixieBaseRules(actors),
    {
      name: 'tasks',
      ruling: 'allow',
      effects: [
        'tasks.start',
        'tasks.message',
        'tasks.send',
        'tasks.stop',
        'tasks.schedule',
        'tasks.unschedule',
      ],
      impact: { destinations: 'none' },
      note: 'nixie works in the background without asking first. What a task does meets the rules itself.',
    },
    {
      name: 'skills',
      ruling: 'allow',
      effects: ['skills.write', 'skills.edit', 'skills.retire'],
      impact: { destinations: 'none' },
      note: 'nixie keeps its own skills, and every version stays.',
    },
    {
      name: 'notebook',
      ruling: 'allow',
      effects: ['notebook.link', 'notebook.retire', 'notebook.forget'],
      impact: { destinations: 'none' },
      note: 'nixie looks after its notebook, and can forget a note.',
    },
  ];
}
