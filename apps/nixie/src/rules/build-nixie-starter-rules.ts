import type { RuleBody } from '@heynixie/rules';
import { HOST_ACTIONS, HOST_CODE_OPERATIONS, SIGN_IN_OPERATIONS } from '../start/constants.ts';
import type { Actors } from '../start/types.ts';

// The generic rules every installation starts with, naming no person: what each allows runs unasked
// from a fresh install on. Anything else asks because no rule allows it, so the user can allow it
// from its card.
export function buildNixieBaseRules(actors: Actors): readonly RuleBody[] {
  return [
    {
      name: 'allow-reads',
      ruling: 'allow',
      impact: { changesData: false },
      note: 'Reading never asks, inside nixie or outside it.',
    },
    {
      name: 'allow-undoable-changes',
      ruling: 'allow',
      impact: { undoable: true, destinations: 'none' },
      note: 'A change that stays inside nixie and can be undone never asks.',
    },
    {
      name: 'allow-reminder-cancel',
      ruling: 'allow',
      effects: ['reminders.cancel'],
      impact: { destinations: 'none' },
      note: "Cancelling a reminder never asks, though it can't be undone.",
    },
    {
      name: 'allow-sign-in',
      ruling: 'allow',
      actors: [actors['sign-in'].id],
      effects: [...SIGN_IN_OPERATIONS],
      note: 'Signing a device in never waits for a question nobody can answer yet.',
    },
    {
      name: 'allow-host-codes',
      ruling: 'allow',
      actors: [actors.host.id],
      effects: [...HOST_CODE_OPERATIONS],
      note: 'A host command issues a code when nobody is signed in to answer, such as for the first device or after every device is lost.',
    },
    {
      name: 'allow-host-approvals',
      ruling: 'allow',
      actors: [actors.host.id],
      effects: [...HOST_ACTIONS],
      note: "Reading the rules, answering a card and ending a mandate never ask on nixie's own machine, because you typed the command.",
    },
    {
      name: 'allow-log-export',
      ruling: 'allow',
      actors: [actors.host.id],
      effects: ['log.export'],
      note: "Exporting the whole log never asks, because only a command typed on nixie's own machine can ask for it.",
    },
  ];
}

// What a new nixie also starts with: the work it does in the background, allowed by name. An import
// leaves these out, because the user's own rules decide. The solver's host is the site that answers a
// page's challenge, or null for an installation that names none.
export function buildNixieStarterRules(
  actors: Actors,
  solverHost: string | null,
): readonly RuleBody[] {
  return [
    ...buildNixieBaseRules(actors),
    {
      name: 'allow-tasks',
      ruling: 'allow',
      effects: [
        'tasks.create',
        'tasks.message',
        'tasks.send',
        'tasks.stop',
        'tasks.end',
        'time.skip',
        'time.postpone',
      ],
      impact: { destinations: 'none' },
      note: 'Creating, steering and scheduling a task never asks. What the task does meets the rules itself.',
    },
    {
      name: 'allow-skills',
      ruling: 'allow',
      effects: ['skills.write', 'skills.edit', 'skills.retire', 'skills.restore'],
      impact: { destinations: 'none' },
      note: 'Keeping skills never asks, and every version stays.',
    },
    {
      name: 'allow-notebook',
      ruling: 'allow',
      effects: ['notebook.link', 'notebook.retire'],
      impact: { destinations: 'none' },
      note: 'Linking and retiring a note never asks.',
    },
    {
      name: 'allow-acting-on-known-sites',
      ruling: 'allow',
      effects: ['computer.fetch', 'computer.send', 'computer.screen-act'],
      impact: { destinations: [{ kind: 'host', in: ['@known', '@owner', '@assistant'] }] },
      note: 'Clicking and typing on a site you know never asks.',
    },
    {
      name: 'allow-commands',
      ruling: 'allow',
      effects: ['computer.run', 'computer.write-file', 'computer.export-file'],
      note: 'Commands and files on the computer never ask, because it is a machine apart from nixie.',
    },
    {
      name: 'allow-computer-care',
      ruling: 'allow',
      effects: [
        'computer.browser-close',
        'computer.hand-over',
        'computer.cancel-hand-over',
        'computer.take-back',
      ],
      note: 'Closing a tab, and asking you to take over the computer, never ask.',
    },
    {
      name: 'allow-account-sign-in',
      ruling: 'allow',
      effects: ['vault.sign-in', 'vault.change-password'],
      note: 'Signing in with an account of the vault, and changing the password of one that the assistant made, never ask.',
    },
    {
      name: 'allow-sign-up',
      ruling: 'allow',
      effects: ['vault.sign-up'],
      impact: { destinations: [{ kind: 'host', in: ['@known', '@owner'] }] },
      note: 'Signing up for an account on a site you know never asks.',
    },
    {
      name: 'ask-changing-your-passwords',
      ruling: 'ask',
      effects: ['vault.change-yours'],
      note: 'Changing the password of an account of yours always asks.',
    },
    ...(solverHost === null ? [] : [buildSolvingRule(solverHost)]),
  ];
}

function buildSolvingRule(solverHost: string): RuleBody {
  return {
    name: 'allow-solving',
    ruling: 'allow',
    effects: ['computer.fetch', 'computer.send'],
    impact: { destinations: [{ kind: 'host', in: [solverHost] }] },
    note: "Sending a page's challenge to the solver that you set never asks.",
  };
}
