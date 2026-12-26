import { expect, test } from 'bun:test';
import { collectGeneralSteps } from './collect-general-steps.ts';

test('#collectGeneralSteps names the sandboxes to delete apart from those of the computer', () => {
  const steps = collectGeneralSteps([
    { sandboxID: 'sbx-code', owner: 'code-run-1' },
    { sandboxID: 'sbx-desktop', owner: 'computer-desktop' },
    { sandboxID: 'sbx-fetch', owner: 'fetch' },
    { sandboxID: 'sbx-old-browser', owner: 'computer-browser' },
    { sandboxID: 'sbx-old-shell', owner: 'computer-shell' },
  ]);

  expect(
    steps.filter((step) => step.kind === 'delete-sandboxes' || step.kind === 'keep-sandboxes'),
  ).toStrictEqual([
    {
      kind: 'delete-sandboxes',
      names: ['sbx-code', 'sbx-fetch'],
      detail: expect.stringContaining('Delete each of these that is still on'),
    },
    {
      kind: 'keep-sandboxes',
      names: ['sbx-desktop', 'sbx-old-browser', 'sbx-old-shell'],
      detail: expect.stringContaining('going back to v1 needs its computer'),
    },
  ]);
});

test('#collectGeneralSteps lists what belongs to no importer, and names no sandbox when v1 left none', () => {
  expect(collectGeneralSteps([])).toStrictEqual([
    {
      kind: 'set-bootstrap',
      names: [
        'NIXIE_MEMORY_PINNED_CORE_TOKENS',
        'NIXIE_MEMORY_INDEX_TOKENS',
        'NIXIE_MEMORY_INDEX_OPEN_TOPIC_ITEMS',
        'NIXIE_MEMORY_INDEX_TOPIC_PAGE',
        'NIXIE_MEMORY_TRIGGER_ITEMS',
      ],
      detail: expect.stringContaining("v1's config file"),
    },
    { kind: 'general', detail: expect.stringMatching(/Models page.*NIXIE_HOME_MODELS/u) },
    { kind: 'general', detail: expect.stringMatching(/quiet hours on nixie's Notices page/u) },
    {
      kind: 'general',
      detail: expect.stringMatching(/Web search page.*images.*Images page.*token.*Mailbox page/u),
    },
    { kind: 'general', detail: expect.stringContaining('Keep v1 stopped') },
    { kind: 'general', detail: expect.stringContaining('Delete the v1 folder and its backups') },
  ]);
});
