import type { RuleInput } from '@heynixie/rules';
import { FORMER_ACCOUNTS } from '../accounts/former-accounts.ts';
import {
  HOST_APPROVAL_ACTIONS,
  HOST_CODE_OPERATIONS,
  HOST_PLACE_OPERATIONS,
  SCREEN_CHANGES,
  SIGN_IN_OPERATIONS,
  WALL_SCREEN_OPERATIONS,
} from '../start/constants.ts';

// The generic rules every installation starts with, naming no person: what each allows runs unasked
// from a fresh install on. Anything else asks because no rule allows it, so the user can allow it
// from its card.
export function buildNixieBaseRules(): readonly RuleInput[] {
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
      name: 'deny-blocked',
      ruling: 'deny',
      impact: {
        destinations: [
          { kind: 'host', in: ['@blocked'] },
          { kind: 'repository-host', in: ['@blocked'] },
          { kind: 'address', in: ['@blocked'] },
          { kind: 'phone-number', in: ['@blocked'] },
        ],
      },
      note: 'nixie never reaches a place you blocked. Without this rule, a block does nothing.',
    },
    {
      name: 'allow-host-places',
      ruling: 'allow',
      system: ['host'],
      effects: [...HOST_PLACE_OPERATIONS],
      note: "Marking a place known, or unmarking it, never asks when you type it on nixie's own machine.",
    },
    {
      name: 'allow-sign-in',
      ruling: 'allow',
      system: ['sign-in'],
      effects: [...SIGN_IN_OPERATIONS],
      note: 'Signing a device in never waits for a question nobody can answer yet.',
    },
    {
      name: 'allow-wall-screens',
      ruling: 'allow',
      system: ['screen'],
      effects: [...WALL_SCREEN_OPERATIONS],
      note: 'A wall screen never waits for a question that nobody is there to answer.',
    },
    {
      name: 'allow-host-codes',
      ruling: 'allow',
      system: ['host'],
      effects: [...HOST_CODE_OPERATIONS],
      note: 'A host command issues a code when nobody is signed in to answer, such as for the first device or after every device is lost.',
    },
    {
      name: 'allow-host-passkey-removal',
      ruling: 'allow',
      system: ['host'],
      effects: ['devices.revoke-passkey'],
      note: "Removing a passkey from a command typed on nixie's own machine never asks, because you may have lost every passkey that could answer.",
    },
    {
      name: 'allow-host-approvals',
      ruling: 'allow',
      system: ['host'],
      effects: [...HOST_APPROVAL_ACTIONS],
      note: "Reading the rules, answering a card and ending a mandate never ask on nixie's own machine, because you typed the command.",
    },
    {
      name: 'allow-host-memory',
      ruling: 'allow',
      system: ['host'],
      effects: ['memory.forget'],
      note: "Forgetting a fact never asks on nixie's own machine, because you typed the command.",
    },
    {
      name: 'allow-log-export',
      ruling: 'allow',
      system: ['host'],
      effects: ['log.export'],
      note: "Exporting the whole log never asks, because only a command typed on nixie's own machine can ask for it.",
    },
    {
      name: 'allow-notifications',
      ruling: 'allow',
      effects: ['notifications.push'],
      note: 'Sending a notice to your own browsers never asks.',
    },
  ];
}

// The solver's host is the site that answers a page's
// challenge. An installation without a solver has its rule too, so one set up later may be asked.
export function buildNixieStarterRules(solverHost: string): readonly RuleInput[] {
  return [
    ...buildNixieBaseRules(),
    {
      name: 'allow-trigger-time-changes',
      ruling: 'allow',
      effects: ['time.skip', 'time.postpone'],
      impact: { destinations: 'none' },
      note: 'Skipping or postponing a trigger occurrence never asks.',
    },
    {
      name: 'allow-trigger-stops',
      ruling: 'allow',
      effects: ['threads.stop-wait'],
      impact: { destinations: 'none' },
      note: "Stopping a trigger never asks, though it can't be undone.",
    },
    {
      name: 'allow-coding-starts',
      ruling: 'allow',
      effects: ['coding.start'],
      impact: { destinations: [{ kind: 'repository-host', in: ['@known', '@owner'] }] },
      note: 'Starting a coding session never asks when you know the host of its repository.',
    },
    {
      name: 'allow-coding-sessions',
      ruling: 'allow',
      effects: ['coding.steer', 'coding.choose', 'coding.message', 'coding.stop'],
      note: 'Working with a session that nixie follows never asks.',
    },
    {
      name: 'allow-images',
      ruling: 'allow',
      effects: ['images.draw', 'images.forget'],
      note: 'Drawing never asks, and neither does forgetting a drawing. Sending a photo of yours to a provider does.',
    },
    {
      name: 'allow-skills',
      ruling: 'allow',
      effects: ['skills.write', 'skills.edit', 'skills.retire', 'skills.restore'],
      impact: { destinations: 'none' },
      note: 'Keeping skills never asks, and every version stays.',
    },
    {
      name: 'allow-google-changes',
      ruling: 'allow',

      // An event with guests has another effect, google.calendar-invite, so it asks.
      effects: [
        'google.mail-label',
        'google.mail-draft',
        'google.calendar-create-event',
        'google.calendar-change-event',
        'google.calendar-cancel-event',
        'google.drive-create',
        'google.drive-change',
      ],
      note: 'A change inside your own Google account that reaches nobody else never asks.',
    },
    {
      name: 'allow-sends-to-known',
      ruling: 'allow',
      effects: ['google.mail-send', 'google.calendar-invite'],
      impact: { destinations: [{ kind: 'address', in: ['@known', '@owner'] }] },
      note: 'A send goes at once when you know everyone it goes to. Any other asks, a reply included.',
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
    {
      name: 'allow-spending',
      ruling: 'allow',
      effects: ['wallet.pay'],
      note: 'Paying at a checkout with a card of the vault never asks. You set the limit of a card at your bank.',
    },
    {
      name: 'allow-wallet-care',
      ruling: 'allow',
      effects: ['wallet.cancel'],
      note: 'Marking a purchase that repeats as cancelled never asks, because it cancels nothing at the shop.',
    },
    {
      name: 'allow-solving',
      ruling: 'allow',
      effects: ['computer.fetch', 'computer.send'],
      impact: { destinations: [{ kind: 'host', in: [solverHost] }] },
      note: "Sending a page's challenge to the solver that you set never asks.",
    },
    {
      name: 'allow-calls',
      ruling: 'allow',
      effects: ['calls.ring', 'calls.brief'],
      impact: { destinations: 'none' },
      note: 'Ringing you, and passing words to your call, never asks. Do not disturb still holds.',
    },
    {
      name: 'allow-screens',
      ruling: 'allow',
      effects: [...SCREEN_CHANGES],
      impact: { destinations: 'none' },
      note: 'Changing what your screens show never asks.',
    },
    {
      name: 'allow-sends-to-known',
      ruling: 'allow',
      effects: ['mail.send'],
      impact: { destinations: [{ kind: 'address', in: ['@known', '@owner', '@assistant'] }] },
      note: 'A send goes at once when you know everyone it goes to. Any other asks, a reply included.',
    },
    {
      name: 'allow-text-forget',
      ruling: 'allow',
      effects: ['texts.forget'],
      impact: { destinations: 'none' },
      note: 'Forgetting a text that came in, such as a used code, never asks.',
    },
    {
      name: 'allow-sends-to-known',
      ruling: 'allow',
      effects: ['texts.send'],
      impact: { destinations: [{ kind: 'phone-number', in: ['@known', '@owner'] }] },
      note: 'A send goes at once when you know everyone it goes to. Any other asks, a reply included.',
    },
    {
      name: 'allow-everyday-actions',
      ruling: 'allow',
      effects: [
        // The upgraded starter must have the same terms so it never counts as a
        // rule the user wrote for work outside an agent's places.
        'models.revoke',
        ...FORMER_ACCOUNTS.flatMap((account) =>
          account.purposes.map((purpose) => `models.revoke.${purpose}.${account.provider}`),
        ),
        'notifications.send',
        'calls.hang-up',
        'calls.decline',
        'models.choose',
        'models.set-model',
        'models.keep-copies',
        'web.disconnect',
        'google.remove-client',
        'google.drive-edit-doc',
        'google.drive-edit-sheet',
        'mail.disconnect',
        'texts.disconnect',
        'mcp.disconnect',
        'coding.disconnect',
        'coding.close',
        'coding.choose',
        'devices.revoke',
        'vault.edit',
        'vault.lock',
        'wallet.mark-not-charged',
        'wallet.mark-paid',
        'rules.end-mandate',
        'screens.switch',
        'screens.remove',
        'conversation.start-fresh',
        'moments.remove-reflection',
      ],
      note: 'An everyday action on your own things never asks.',
    },
  ];
}
