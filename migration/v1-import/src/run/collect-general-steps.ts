import type { FollowUp } from './collect-follow-ups.ts';
import type { V1Sandbox } from './types.ts';

// The sandbox of v1's computer, and the two that an earlier v1 kept the computer's files in until it
// had copied them over.
const COMPUTER_OWNERS: ReadonlySet<string> = new Set([
  'computer-desktop',
  'computer-browser',
  'computer-shell',
]);

// What you do by hand that belongs to no one importer, in the order to do it. The steps that wait
// until you are happy with the move come last.
export function collectGeneralSteps(sandboxes: readonly V1Sandbox[]): readonly FollowUp[] {
  const computers = sandboxes.filter((sandbox) => COMPUTER_OWNERS.has(sandbox.owner));
  const others = sandboxes.filter((sandbox) => !COMPUTER_OWNERS.has(sandbox.owner));

  return [
    {
      kind: 'set-bootstrap',
      names: [
        'NIXIE_MEMORY_PINNED_CORE_TOKENS',
        'NIXIE_MEMORY_INDEX_TOKENS',
        'NIXIE_MEMORY_INDEX_OPEN_TOPIC_ITEMS',
        'NIXIE_MEMORY_INDEX_TOPIC_PAGE',
        'NIXIE_MEMORY_TRIGGER_ITEMS',
      ],
      detail:
        "Start v2 with each of these that v1's config file set under memory. The import reads none of them.",
    },
    {
      kind: 'general',
      detail:
        "Connect each model provider on nixie's Models page. The import brings no key and no plan. Name a model server of your own in NIXIE_HOME_MODELS instead.",
    },
    {
      kind: 'general',
      detail:
        "Set your quiet hours on nixie's Notices page, if v1's config file set them. The import doesn't read them.",
    },
    {
      kind: 'general',
      detail:
        "Set again each key that v1 read from its secrets file: the search key on nixie's Web search page, the keys for images on its Images page, and the mailbox's token on its Mailbox page.",
    },
    {
      kind: 'general',
      detail:
        "Keep v1 stopped. Two running copies would both answer your mail and use up each other's sign-ins.",
    },
    ...(others.length === 0
      ? []
      : [
          {
            kind: 'delete-sandboxes' as const,
            names: others.map((sandbox) => sandbox.sandboxID),
            detail:
              'Delete each of these that is still on the sandbox host. v1 made them, and nixie removes only the sandboxes that it labelled.',
          },
        ]),
    ...(computers.length === 0
      ? []
      : [
          {
            kind: 'keep-sandboxes' as const,
            names: computers.map((sandbox) => sandbox.sandboxID),
            detail:
              'Leave these on the sandbox host until you are happy with the move, because going back to v1 needs its computer. Then delete each one that is still there.',
          },
        ]),
    {
      kind: 'general',
      detail:
        "Delete the v1 folder and its backups once you no longer need them. A forget in v2 doesn't reach them.",
    },
  ];
}
