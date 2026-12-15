import { expect, test } from 'bun:test';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
import type { Rule } from '../types';
import { parseRuleFiles } from './parse-rule-files';
import { renderRule } from './render-rule';

test.each<[string, Rule, string]>([
  [
    'ask-household-entries',
    { id: 'ask-household-entries', outcome: 'ask', vaultGroups: ['g-1', 'g-2'] },
    '**Ask** before a call when the entry sits in the vault group `g-1` or `g-2`.',
  ],
  [
    'allow-mail-to-team',
    {
      id: 'allow-mail-to-team',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['*@example.com'],
    },
    '**Allow** `mail.send` when every destination matches `*@example.com`.',
  ],
  [
    'allow-groceries',
    {
      id: 'allow-groceries',
      outcome: 'allow',
      tools: ['shop.order'],
    },
    '**Allow** `shop.order`.',
  ],
  [
    'ask-mail-attachments',
    {
      id: 'ask-mail-attachments',
      outcome: 'ask',
      tools: ['mail.send'],
      checks: [{ arg: 'attachments', op: 'matches', value: '*' }],
    },
    '**Ask** before `mail.send` when `attachments` matches `*`.',
  ],
  [
    'ask-coding-sessions',
    { id: 'ask-coding-sessions', outcome: 'ask', tools: ['coding.start'] },
    '**Ask** before `coding.start`.',
  ],
  [
    'allow-any-task-start',
    { id: 'allow-any-task-start', outcome: 'allow', tools: ['task.start/*'] },
    '**Allow** `task.start/*`.',
  ],
  [
    'deny-net-mail',
    {
      id: 'deny-net-mail',
      outcome: 'deny',
      tools: ['mail.send', 'mail.reply'],
      destinations: ['*.net', '*.org'],
    },
    '**Deny** `mail.send` or `mail.reply` when a destination matches `*.net` or `*.org`.',
  ],
  [
    'allow-reads',
    { id: 'allow-reads', outcome: 'allow', effects: ['read', 'fetch', 'write'] },
    '**Allow** a call when every effect it has is `read`, `fetch` or `write`.',
  ],
  [
    'ask-deletes',
    { id: 'ask-deletes', outcome: 'ask', effects: ['delete'] },
    '**Ask** before a call when it has the effect `delete`.',
  ],
  [
    'ask-memory-off-claude',
    {
      id: 'ask-memory-off-claude',
      outcome: 'ask',
      tools: ['task.start/sandbox'],
      checks: [
        { arg: 'memory', op: 'eq', value: 'read' },
        { arg: 'model', op: 'in', value: ['glm', 'sol'] },
      ],
    },
    '**Ask** before starting a task in sandbox when `memory` is `read` and `model` is `glm` or `sol`.',
  ],
  [
    'ask-triage-sends',
    {
      id: 'ask-triage-sends',
      outcome: 'ask',
      effects: ['send'],
      contexts: ['task'],
      tasks: ['inbox-triage', 'evening'],
    },
    '**Ask** before a call when it has the effect `send`, it runs in a task and it runs as a task of the definition `inbox-triage` or `evening`.',
  ],
  [
    'allow-own-memories',
    {
      id: 'allow-own-memories',
      outcome: 'allow',
      tools: ['memory.remember'],
      sources: ['owner', 'own_data'],
    },
    '**Allow** `memory.remember` when its content comes only from you or your own data.',
  ],
  [
    'ask-outside-memories',
    {
      id: 'ask-outside-memories',
      outcome: 'ask',
      tools: ['memory.remember'],
      sources: ['outside'],
    },
    '**Ask** before `memory.remember` when any of its content comes from outside.',
  ],
  [
    'allow-invites-today',
    {
      id: 'allow-invites-today',
      outcome: 'allow',
      tools: ['calendar.invite'],
      expires: '2026-11-07T23:59:00.000Z',
    },
    '**Allow** `calendar.invite`, until 2026-11-07T23:59:00.000Z.',
  ],
  [
    'deny-big-sends',
    {
      id: 'deny-big-sends',
      outcome: 'deny',
      tools: ['mail.send'],
      cel: 'size(args.to) > 20',
      note: 'Large sends wait.',
    },
    '**Deny** `mail.send`, when its condition holds.',
  ],
  [
    'allow-small-sends',
    {
      id: 'allow-small-sends',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['*@school.example'],
      cel: 'size(args.to) < 3',
      note: 'Small sends.',
    },
    '**Allow** `mail.send` when every destination matches `*@school.example`, when its condition holds.',
  ],
])('it renders %s as one sentence', (_id, rule, sentence) => {
  expect(renderRule(rule)).toBe(sentence);
});

test('it renders every rule of the starter template as one sentence', async () => {
  const text = await Bun.file(
    join(import.meta.dir, '../../../../deploy/compose/definitions/rules/starter.yaml'),
  ).text();

  const parsed = parseRuleFiles(new Map([['rules/starter.yaml', text]]));

  invariant(parsed.status === 'parsed');

  expect(parsed.rules.map((entry) => [entry.rule.id, renderRule(entry.rule)])).toStrictEqual([
    [
      'allow-browser-close',
      '**Allow** `computer.browser_close` when every effect it has is `write`.',
    ],
    ['allow-call-end', '**Allow** `call.hang_up` when every effect it has is `write`.'],
    [
      'allow-coding-input',
      '**Allow** `coding.message` or `coding.steer` when every destination matches `atc:*`.',
    ],
    [
      'allow-coding-spawns',
      '**Allow** `coding.spawn` or `coding.start` when every destination matches a place you know, one of your own or a destination of the task.',
    ],
    [
      'allow-files',
      '**Allow** `computer.export_file` or `computer.write_file` when every effect it has is `write`.',
    ],
    ['allow-forget-retry', '**Allow** `forget.retry` when every effect it has is `delete`.'],
    [
      'allow-gallery',
      '**Allow** `image.import`, `image.name`, `image.pin` or `image.unpin` when every effect it has is `write`.',
    ],
    [
      'allow-handovers',
      '**Allow** `computer.handover` or `computer.handover_cancel` when every effect it has is `write`.',
    ],
    [
      'allow-mandate-proposals',
      '**Allow** `rule.propose_mandate` when every effect it has is `write`.',
    ],
    [
      'allow-memory-writes',
      '**Allow** `memory.edit`, `memory.pin`, `memory.remember`, `memory.retire`, `memory.retopic`, `memory.set_fold`, `memory.unpin`, `moment.edit`, `moment.keep`, `moment.link` or `moment.retire` when every effect it has is `memory_write`.',
    ],
    [
      'allow-narrowing',
      '**Allow** a call when every effect it has is `budget_lower` or `policy_narrow`.',
    ],
    [
      'allow-notebook',
      '**Allow** `notebook.edit`, `notebook.edit_checklist`, `notebook.link`, `notebook.retire`, `notebook.unlink`, `notebook.unretire` or `notebook.write` when every effect it has is `write`.',
    ],
    [
      'allow-package-installs',
      '**Allow** `device.add_package` when every destination matches `*`.',
    ],
    [
      'allow-payment-cancellation',
      '**Allow** `wallet.cancel` when every effect it has is `write`.',
    ],
    [
      'allow-personal-erasure',
      '**Allow** `image.forget`, `notebook.forget` or `phone.forget` when every effect it has is `delete`.',
    ],
    [
      'allow-preview-saving',
      '**Allow** `device.preview` when every effect it has is `read` or `write`.',
    ],
    ['allow-prompts', '**Allow** `prompt.edit` when every effect it has is `write`.'],
    ['allow-reads', '**Allow** a call when every effect it has is `fetch` or `read`.'],
    ['allow-ringing', '**Allow** `call.ring` when every effect it has is `write`.'],
    ['allow-sandboxed-code', '**Allow** a call when every effect it has is `code_run`.'],
    ['allow-scheduling', '**Allow** a call when every effect it has is `schedule`.'],
    [
      'allow-sends-within-limits',
      "**Allow** a call when every effect it has is `fetch` or `send` and every destination matches your assistant's mailbox, a place you know, one of your own or a destination of the task.",
    ],
    [
      'allow-service-writes',
      '**Allow** `calendar.cancel_event`, `calendar.change_event`, `calendar.create_event`, `drive.change`, `drive.create`, `gmail.draft` or `gmail.label` when every effect it has is `write` and every destination matches a place you know, one of your own or a destination of the task.',
    ],
    ['allow-shell', '**Allow** `computer.run` when every effect it has is `computer_run`.'],
    ['allow-sign-in', '**Allow** a call when every effect it has is `sign_in`.'],
    [
      'allow-sign-ups',
      '**Allow** a call when every effect it has is `account_create` and every destination matches a place you know, one of your own or a destination of the task.',
    ],
    ['allow-silent-end', '**Allow** `turn.end_silently` when every effect it has is `write`.'],
    [
      'allow-skills',
      '**Allow** `skill.edit`, `skill.retire` or `skill.write` when every effect it has is `write`.',
    ],
    ['allow-spending', '**Allow** `wallet.pay` when every destination matches `*`.'],
    [
      'allow-stop-started-sessions',
      '**Allow** `coding.stop` when `origin` is `started` and every destination matches `atc:*`.',
    ],
    ['allow-take-back', '**Allow** a call when every effect it has is `computer_take_back`.'],
    [
      'allow-tasks',
      '**Allow** `task.close`, `task.message`, `task.report` or `task.start` when every effect it has is `write`.',
    ],
    ['allow-wake-rules', '**Allow** `gmail.wake_set`.'],
    ['allow-withdrawal', '**Allow** `proposal.withdraw` when every effect it has is `write`.'],
    ['ask-exports', '**Ask** before a call when it has the effect `export`.'],
    [
      'ask-permanent-deletes',
      '**Ask** before a call when it has the effect `delete`, except when the tool is `forget.retry`, `image.forget`, `notebook.forget` or `phone.forget`.',
    ],
    ['ask-rotating-saved-accounts', '**Ask** before `account.rotate` when `createdBy` is `user`.'],
    [
      'draft-widgets',
      '**Allow** `widget.edit`, `widget.instantiate`, `widget.retire` or `widget.write` when every effect it has is `write`.',
    ],
    [
      'manage-displays',
      '**Allow** `device.layout`, `device.layout_restore`, `device.region`, `device.set_idle`, `device.show`, `widget.publish`, `widget.send` or `widget.set_inputs` when every effect it has is `write`.',
    ],
    ['save-layouts', '**Allow** `device.layout_save` when every effect it has is `write`.'],
    ['show-files', '**Allow** `file.send` when every effect it has is `write`.'],
  ]);
});

test.each<[string, Rule, string]>([
  [
    'an ask rule with one block',
    {
      id: 'ask-permanent-deletes',
      outcome: 'ask',
      effects: ['delete'],
      except: [{ tasks: ['tidy-downloads'], tools: ['files.delete'] }],
    },
    '**Ask** before a call when it has the effect `delete`, except when the tool is `files.delete` and it runs as a task of the definition `tidy-downloads`.',
  ],
  [
    'an ask rule with two blocks, each in the words of an allow',
    {
      id: 'ask-sends',
      outcome: 'ask',
      effects: ['send'],
      except: [{ effects: ['send'] }, { destinations: ['sam@example.org'] }],
      cel: 'size(args.to) > 1',
      note: 'Group sends.',
    },
    '**Ask** before a call when it has the effect `send`, when its condition holds, except when every effect it has is `send` or every destination matches `sam@example.org`.',
  ],
  [
    'an allow rule with a block in the words of an ask',
    {
      id: 'allow-reads',
      outcome: 'allow',
      effects: ['read', 'fetch'],
      except: [{ effects: ['fetch'] }],
    },
    '**Allow** a call when every effect it has is `read` or `fetch`, except when it has the effect `fetch`.',
  ],
])('it renders %s with its blocks at the end', (_title, rule, sentence) => {
  expect(renderRule(rule)).toBe(sentence);
});

test('it shows each vault group by its name and keeps the short ID of a group whose name is gone', () => {
  const sentence = renderRule(
    { id: 'ask-groups', outcome: 'ask', vaultGroups: ['g-1', 'g-2'] },
    new Map([['g-1', 'household']]),
  );

  expect(sentence).toBe(
    '**Ask** before a call when the entry sits in the vault group `household` or `g-2`.',
  );
});
