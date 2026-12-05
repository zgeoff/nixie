import { expect, onTestFinished, test } from 'bun:test';
import { featureBudgets } from '@heynixie/policy/budget';
import { definitionSections } from '../section/definition-sections';
import { buildStubSection } from '../test-utils/build-stub-section';
import { buildTestTaskSeed } from '../test-utils/build-test-task-seed';
import { useStubSection } from '../test-utils/use-stub-section';
import { buildContentHash } from '../utils/build-content-hash';
import { parseDefinitions } from './parse-definitions';

test('it reads the format version and the persona, and lists every other file unapplied', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 2\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['rules/mail.yaml', new TextEncoder().encode('id: mail\noutcome: deny\n')],
    ['tasks/morning/task.yaml', new TextEncoder().encode('name: Morning\nbrief: Plan the day.\n')],
    ['notes.md', new TextEncoder().encode('# Notes\n')],
  ]);

  expect(
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toStrictEqual({
    effects: new Map(),
    places: [],
    formatVersion: 2,
    persona: '# Persona\n',
    skills: [],
    conversationSkills: [],
    prompts: {},
    retiredPromptKeys: [],
    rules: [],
    budgets: [],
    ruleWarnings: [],
    toolRenames: [],
    tasks: [],
    taskWarnings: [],
    sections: {},
    sectionProblems: [],
    unapplied: ['notes.md', 'rules/mail.yaml', 'tasks/morning/task.yaml'],
  });
});

test('it lists a malformed yaml file under tasks/ unapplied and refuses nothing', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 4\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['tasks/unused.yaml', new TextEncoder().encode('value: [')],
    ['tasks/morning/task.yaml', new TextEncoder().encode('name: Morning\nbrief: Plan the day.\n')],
    ['tasks/morning/spare.yaml', new TextEncoder().encode('value: [')],
  ]);

  const parsed = parseDefinitions(
    { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
    buildTestTaskSeed(),
  );

  expect(parsed.unapplied).toStrictEqual(['tasks/morning/spare.yaml', 'tasks/unused.yaml']);
  expect(parsed.tasks.map((task) => task.id)).toStrictEqual(['morning']);
});

test('it refuses definitions without a manifest', () => {
  const files = new Map([['persona.md', new TextEncoder().encode('# Persona\n')]]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, 'nixie.yaml: the definitions have no manifest');
});

test.each([
  ['format 8, which a newer release writes', 'format: 8\n'],
  ['format 1, which two releases back wrote', 'format: 1\n'],
  ['format 0', 'format: 0\n'],
])('it refuses a manifest with %s', (_label, manifest) => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode(manifest)],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(
    Error,
    /^nixie\.yaml: format \d is not one this release reads, which is 2 or 3 or 4 or 5 or 6 or 7$/u,
  );
});

test.each([
  ['no format', 'name: mine\n'],
  ['a text format', 'format: one\n'],
  ['a fractional format', 'format: 1.5\n'],
])('it refuses a manifest with %s', (_label, manifest) => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode(manifest)],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, 'nixie.yaml: format must be a whole number');
});

test('it refuses definitions without a persona', () => {
  const files = new Map([['nixie.yaml', new TextEncoder().encode('format: 2\n')]]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, 'persona.md: the definitions have no persona');
});

test('it refuses an empty persona', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 2\n')],
    ['persona.md', new TextEncoder().encode(' \n\n')],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, 'persona.md: the persona is empty');
});

test('it refuses a persona that is not UTF-8 text', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 2\n')],
    ['persona.md', Uint8Array.from([0xff, 0xfe, 0x00])],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, 'persona.md: the file is not UTF-8 text');
});

test('it refuses an unapplied YAML file that fails to parse', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 2\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['rules/mail.yaml', new TextEncoder().encode('id: [mail\n')],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, /^rules\/mail\.yaml: YAML Parse error/u);
});

test('it refuses an unapplied JSON file that fails to parse', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 2\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['rules/morning.json', new TextEncoder().encode('{"id":')],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, /^rules\/morning\.json: JSON Parse error/u);
});

test('it ignores the prompts map under format 2 and lists its part files as unapplied', () => {
  const files = new Map([
    [
      'nixie.yaml',
      new TextEncoder().encode(
        'format: 2\nprompts:\n  compaction:\n    safety: prompts/writer.md\n',
      ),
    ],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['prompts/writer.md', new TextEncoder().encode('Quote every fact.\n')],
  ]);

  expect(
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toStrictEqual({
    effects: new Map(),
    places: [],
    formatVersion: 2,
    persona: '# Persona\n',
    skills: [],
    conversationSkills: [],
    prompts: {},
    retiredPromptKeys: [],
    rules: [],
    budgets: [],
    ruleWarnings: [],
    toolRenames: [],
    tasks: [],
    taskWarnings: [],
    sections: {},
    sectionProblems: [],
    unapplied: ['prompts/writer.md'],
  });
});

test('it refuses a skill file that is not UTF-8 text', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 2\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['skills/pdf-forms/form.pdf', Uint8Array.from([0x25, 0x50, 0xff, 0xfe])],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, 'skills/pdf-forms/form.pdf: the file is not UTF-8 text');
});

test('it reads each skill under format 2, and lists none of its files as unapplied', () => {
  const skill = '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n';
  const script = 'print("high water")\n';

  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 2\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['skills/tide-tables/SKILL.md', new TextEncoder().encode(skill)],
    ['skills/tide-tables/scripts/read.py', new TextEncoder().encode(script)],
  ]);

  const folder = new Map([
    ['SKILL.md', new TextEncoder().encode(skill)],
    ['scripts/read.py', new TextEncoder().encode(script)],
  ]);

  expect(
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toStrictEqual({
    effects: new Map(),
    places: [],
    formatVersion: 2,
    persona: '# Persona\n',
    skills: [
      {
        name: 'tide-tables',
        skillHash: buildContentHash(folder),
        origin: 'definitions',
        frontmatter: {
          name: 'tide-tables',
          description: 'Reads a tide table.',
          license: null,
          compatibility: null,
          allowedTools: null,
          metadata: {},
        },
        files: new Map([
          ['SKILL.md', skill],
          ['scripts/read.py', script],
        ]),
      },
    ],
    conversationSkills: ['tide-tables'],
    prompts: {},
    retiredPromptKeys: [],
    rules: [],
    budgets: [],
    ruleWarnings: [],
    toolRenames: [],
    tasks: [],
    taskWarnings: [],
    sections: {},
    sectionProblems: [],
    unapplied: [],
  });
});

test('it gives the conversation only the skills that the manifest lists', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 2\nskills: [tide-tables]\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    [
      'skills/tide-tables/SKILL.md',
      new TextEncoder().encode('---\nname: tide-tables\ndescription: Reads a tide table.\n---\n'),
    ],
    [
      'skills/bird-log/SKILL.md',
      new TextEncoder().encode('---\nname: bird-log\ndescription: Logs a bird sighting.\n---\n'),
    ],
  ]);

  const parsed = parseDefinitions(
    {
      contentHash: 'c',
      files,
      revision: 'r',
      repository: null,
      skipped: [],
    },
    buildTestTaskSeed(),
  );

  expect(parsed.conversationSkills).toStrictEqual(['tide-tables']);
});

test('it gives the conversation each listed skill once, in name order', () => {
  const files = new Map([
    [
      'nixie.yaml',
      new TextEncoder().encode('format: 2\nskills: [tide-tables, bird-log, tide-tables]\n'),
    ],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    [
      'skills/tide-tables/SKILL.md',
      new TextEncoder().encode('---\nname: tide-tables\ndescription: Reads a tide table.\n---\n'),
    ],
    [
      'skills/bird-log/SKILL.md',
      new TextEncoder().encode('---\nname: bird-log\ndescription: Logs a bird sighting.\n---\n'),
    ],
  ]);

  const parsed = parseDefinitions(
    {
      contentHash: 'c',
      files,
      revision: 'r',
      repository: null,
      skipped: [],
    },
    buildTestTaskSeed(),
  );

  expect(parsed.conversationSkills).toStrictEqual(['bird-log', 'tide-tables']);
});

test('it refuses a manifest skill list that names no skill', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 2\nskills: [tide-table]\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    [
      'skills/tide-tables/SKILL.md',
      new TextEncoder().encode('---\nname: tide-tables\ndescription: Reads a tide table.\n---\n'),
    ],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, 'nixie.yaml: skills: no skill is named tide-table');
});

test('it refuses a manifest skill list that is not a list of names', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 2\nskills: tide-tables\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, 'nixie.yaml: skills must be a list of skill names');
});

test('it refuses a skill under format 2 whose SKILL.md fails a seed check', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 2\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['skills/tide-tables/SKILL.md', new TextEncoder().encode('# Tides\n')],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(
    Error,
    'skills/tide-tables/SKILL.md: the file does not open with YAML frontmatter between --- lines',
  );
});

test('it reads a part override from its file and a template inline under format 3, and lists only the unread prompt files as unapplied', () => {
  const manifest = [
    'format: 3',
    'prompts:',
    '  task:',
    '    safety: prompts/compaction-safety.md',
    '  compaction:',
    '    _template: |',
    '      {{ parts.instruction }}',
    '',
  ].join('\n');

  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode(manifest)],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['prompts/compaction-safety.md', new TextEncoder().encode('Quote {{ owner.name }} exactly.\n')],
    ['prompts/draft.md', new TextEncoder().encode('Not used yet.\n')],
  ]);

  expect(
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toStrictEqual({
    effects: new Map(),
    places: [],
    formatVersion: 3,
    persona: '# Persona\n',
    skills: [],
    conversationSkills: [],
    prompts: {
      task: { parts: { safety: 'Quote {{ owner.name }} exactly.' }, template: null },
      compaction: { parts: {}, template: '{{ parts.instruction }}' },
    },
    rules: [],
    budgets: [],
    retiredPromptKeys: [],
    ruleWarnings: [],
    toolRenames: [],
    tasks: [],
    taskWarnings: [],
    sections: {},
    sectionProblems: [],
    unapplied: ['prompts/draft.md'],
  });
});

test('it drops the final Windows line breaks of a part file', () => {
  const files = new Map([
    [
      'nixie.yaml',
      new TextEncoder().encode(
        'format: 3\nprompts:\n  compaction:\n    safety: prompts/writer.md\n',
      ),
    ],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['prompts/writer.md', new TextEncoder().encode('Quote every fact.\r\nKeep it short.\r\n\r\n')],
  ]);

  expect(
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ).prompts,
  ).toStrictEqual({
    compaction: { parts: { safety: 'Quote every fact.\r\nKeep it short.' }, template: null },
  });
});

test('it reads no override under format 3 when the manifest has no prompts map', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 3\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
  ]);

  expect(
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ).prompts,
  ).toStrictEqual({});
});

test.each([
  [
    'an unknown prompt',
    'format: 3\nprompts:\n  greeter:\n    safety: prompts/greeter.md\n',
    [],
    'nixie.yaml: prompts: no prompt is named greeter; the prompts are content-checker, retirement-checker, session, compaction, task',
  ],
  [
    'an unknown part',
    'format: 3\nprompts:\n  compaction:\n    tone: prompts/tone.md\n',
    [],
    'nixie.yaml: prompts.compaction: the prompt has no part tone; its parts are instruction, safety',
  ],
  [
    'a part that is not a file path',
    'format: 3\nprompts:\n  compaction:\n    safety: 5\n',
    [],
    'nixie.yaml: prompts.compaction.safety must be the path of a file',
  ],
  [
    'a part file that the definitions do not hold',
    'format: 3\nprompts:\n  compaction:\n    safety: prompts/missing.md\n',
    [],
    'nixie.yaml: prompts.compaction.safety: the definitions hold no file prompts/missing.md',
  ],
  [
    'a part file that reads a path the prompt does not have',
    'format: 3\nprompts:\n  session:\n    safety: prompts/session.md\n',
    [{ path: 'prompts/session.md', text: 'Answer {{ assistant.name }} kindly.\n' }],
    'prompts/session.md: the safety part of the session prompt reads {{ assistant.name }}, which it does not accept; it accepts persona, skillCatalog, owner.name, deferredTools, parts.skillCatalog, parts.placement, parts.placementTask, parts.deferredTools, parts.output',
  ],
  [
    'a template that reads a path the prompt does not have',
    'format: 3\nprompts:\n  retirement-checker:\n    _template: "{{ parts.safety }} {{ owner.name }}"\n',
    [],
    'nixie.yaml: the template of the retirement-checker prompt reads {{ owner.name }}, which it does not accept; it accepts parts.instruction, parts.safety',
  ],
])('it refuses a prompts map with %s', (_label, manifest, extraFiles, message) => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode(manifest)],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ...extraFiles.map((file): [string, Uint8Array] => [
      file.path,
      new TextEncoder().encode(file.text),
    ]),
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, message);
});

test('it refuses a part file that is not UTF-8 text', () => {
  const files = new Map([
    [
      'nixie.yaml',
      new TextEncoder().encode(
        'format: 3\nprompts:\n  compaction:\n    safety: prompts/writer.md\n',
      ),
    ],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['prompts/writer.md', Uint8Array.from([0x51, 0xff, 0xfe])],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, 'prompts/writer.md: the file is not UTF-8 text');
});

test('it parses the budgets of a format 5 repo with their hashes, and the lift that names one', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 5\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    [
      'budgets/shopping.yaml',
      new TextEncoder().encode('shopping-month:\n  counts: spend\n  limit: 100\n  period: month\n'),
    ],
    [
      'rules/shop.yaml',
      new TextEncoder().encode(
        'allow-groceries:\n  outcome: allow\n  tools: [shop.order]\n  lift: { perAction: 20, budget: shopping-month }\n',
      ),
    ],
  ]);

  const parsed = parseDefinitions(
    { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
    buildTestTaskSeed(),
  );

  expect(parsed.budgets).toStrictEqual([
    {
      id: 'shopping-month',
      counts: 'spend',
      limitMicros: 100_000_000,
      period: 'month',
      hash: expect.stringMatching(/^[0-9a-f]{64}$/u),
    },
  ]);

  expect(parsed.rules).toMatchObject([
    { rule: { lift: { perAction: 20, budget: 'shopping-month' } } },
  ]);

  expect(parsed.unapplied).toStrictEqual([]);
});

test('it leaves budget files unapplied in a format 4 repo', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 4\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    [
      'budgets/shopping.yaml',
      new TextEncoder().encode('shopping-month:\n  counts: spend\n  limit: 100\n  period: month\n'),
    ],
  ]);

  const parsed = parseDefinitions(
    { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
    buildTestTaskSeed(),
  );

  expect(parsed.budgets).toStrictEqual([]);
  expect(parsed.unapplied).toStrictEqual(['budgets/shopping.yaml']);
});

test('it refuses a budget ID that 2 files define, with both file names', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 5\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    [
      'budgets/a.yaml',
      new TextEncoder().encode('shopping-month:\n  counts: spend\n  limit: 100\n  period: month\n'),
    ],
    [
      'budgets/b.yaml',
      new TextEncoder().encode('shopping-month:\n  counts: spend\n  limit: 50\n  period: month\n'),
    ],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(
    Error,
    'budgets/b.yaml: the budget ID shopping-month is also in budgets/a.yaml, and an ID names one budget',
  );
});

test.each([
  [
    'a lift of a budget the definitions lack',
    'allow-x:\n  outcome: allow\n  lift: { perAction: 20, budget: pet-month }\n',
    'rules/x.yaml: allow-x.lift.budget: the definitions have no budget pet-month',
  ],
  [
    'a lift of a budget that counts a tool',
    'allow-x:\n  outcome: allow\n  lift: { perAction: 20, budget: web.search-day }\n',
    'rules/x.yaml: allow-x.lift.budget: the budget web.search-day counts tool:web.search, and a lift needs a budget that counts spend',
  ],
  [
    'a lift with no budget',
    'allow-x:\n  outcome: allow\n  lift: { perAction: 20 }\n',
    'rules/x.yaml: allow-x.lift.budget: Invalid input: expected string, received undefined',
  ],
])('it refuses %s', (_label, rule, message) => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 5\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    [
      'budgets/tools.yaml',
      new TextEncoder().encode(
        'web.search-day:\n  counts: tool:web.search\n  limit: 5\n  period: day\n',
      ),
    ],
    ['rules/x.yaml', new TextEncoder().encode(rule)],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, message);
});

test('it parses a lift that names a budget a feature keeps, once the feature lists it', () => {
  featureBudgets.reservePrefix('card-');

  featureBudgets.add('shelf', {
    list: () => [{ id: 'card-x1', counts: 'spend', limitMicros: 65_000_000, period: 'month' }],
    read: () =>
      Promise.resolve([
        { id: 'card-x1', counts: 'spend', limitMicros: 65_000_000, period: 'month' },
      ]),
  });

  onTestFinished(() => {
    featureBudgets.clear();
  });

  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 5\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    [
      'rules/shop.yaml',
      new TextEncoder().encode(
        'allow-x:\n  outcome: allow\n  tools: [shop.order]\n  lift: { perAction: 20, budget: card-x1 }\n',
      ),
    ],
  ]);

  const parsed = parseDefinitions(
    { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
    buildTestTaskSeed(),
  );

  expect(parsed.rules).toMatchObject([{ rule: { lift: { perAction: 20, budget: 'card-x1' } } }]);
});

test('it parses a rule whose lift names a budget a feature no longer lists, with no lift', () => {
  featureBudgets.reservePrefix('card-');

  onTestFinished(() => {
    featureBudgets.clear();
  });

  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 5\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    [
      'rules/shop.yaml',
      new TextEncoder().encode(
        'allow-x:\n  outcome: allow\n  tools: [shop.order]\n  lift: { perAction: 20, budget: card-x1 }\n',
      ),
    ],
  ]);

  const parsed = parseDefinitions(
    { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
    buildTestTaskSeed(),
  );

  expect(parsed.rules.map((entry) => entry.rule.lift)).toStrictEqual([undefined]);
});

test('it reads the section that a feature adds from its format', () => {
  useStubSection();

  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 5\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['extras/extras.yaml', new TextEncoder().encode('count: 5\n')],
    ['extras/prompt.md', new TextEncoder().encode('Speak plainly.\n')],
  ]);

  const parsed = parseDefinitions(
    { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
    buildTestTaskSeed(),
  );

  expect([parsed.sections, parsed.unapplied]).toStrictEqual([
    { extras: { count: 5 } },
    ['extras/prompt.md'],
  ]);
});

test('it reports a file of a section with a fault, applies none of it and never refuses the seed', () => {
  useStubSection();

  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 5\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['extras/extras.yaml', new TextEncoder().encode('count: [unclosed\n')],
    ['extras/other.yaml', new TextEncoder().encode('key: [unclosed\n')],
  ]);

  const parsed = parseDefinitions(
    { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
    buildTestTaskSeed(),
  );

  expect([parsed.sections, parsed.sectionProblems, parsed.unapplied]).toStrictEqual([
    {},
    [
      {
        event: 'definitions.extras_file_skipped',
        path: 'extras/extras.yaml',
        reason: expect.any(String),
      },
    ],
    ['extras/extras.yaml', 'extras/other.yaml'],
  ]);
});

test('it leaves the files of a section unapplied below the format that reads it', () => {
  useStubSection();

  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 4\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['extras/extras.yaml', new TextEncoder().encode('count: 5\n')],
  ]);

  const parsed = parseDefinitions(
    { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
    buildTestTaskSeed(),
  );

  expect([parsed.sections, parsed.unapplied]).toStrictEqual([{}, ['extras/extras.yaml']]);
});

test('it reads places.yaml of format 7 and leaves it out of the unapplied files', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 7\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    [
      'places.yaml',
      new TextEncoder().encode(
        '- place: "*.library.example.org"\n  trust: read\n  name: Library\n',
      ),
    ],
  ]);

  const parsed = parseDefinitions(
    { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
    buildTestTaskSeed(),
  );

  expect({ places: parsed.places, unapplied: parsed.unapplied }).toStrictEqual({
    places: [
      {
        key: { kind: 'site', domain: 'library.example.org', subdomains: true },
        trust: 'read',
        name: 'Library',
      },
    ],
    unapplied: [],
  });
});

test('it lists places.yaml unapplied in a format before 7, and reads no place', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 6\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['places.yaml', new TextEncoder().encode('- place: example.org\n  trust: read\n')],
  ]);

  const parsed = parseDefinitions(
    { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
    buildTestTaskSeed(),
  );

  expect({ places: parsed.places, unapplied: parsed.unapplied }).toStrictEqual({
    places: [],
    unapplied: ['places.yaml'],
  });
});

test('it refuses the definitions when places.yaml holds one bad line', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 7\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['places.yaml', new TextEncoder().encode('- place: example.org\n  trust: loud\n')],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrow(/places\.yaml/u);
});

test.each([
  { keys: ['writer'], manifest: 'writer:\n    safety: prompts/old.md\n' },
  { keys: ['consolidator'], manifest: 'consolidator: {}\n' },
  {
    keys: ['writer', 'consolidator'],
    manifest: 'writer: {}\n  consolidator:\n    safety: prompts/old.md\n',
  },
])('it drops the retired prompt keys $keys, keeps the other prompts and names each', (row) => {
  const files = new Map([
    [
      'nixie.yaml',
      new TextEncoder().encode(
        `format: 3\nprompts:\n  ${row.manifest}  task:\n    safety: prompts/safety.md\n`,
      ),
    ],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['prompts/safety.md', new TextEncoder().encode('Quote every fact.\n')],
    ['prompts/old.md', new TextEncoder().encode('Old text.\n')],
  ]);

  const parsed = parseDefinitions(
    { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
    buildTestTaskSeed(),
  );

  expect({ keys: parsed.retiredPromptKeys, prompts: parsed.prompts }).toStrictEqual({
    keys: row.keys.map((key) => `prompts.${key}`),
    prompts: { task: { parts: { safety: 'Quote every fact.' }, template: null } },
  });
});

test.each([2, 3])(
  'it names a retired prompt key under format %i, whatever the key holds',
  (format) => {
    const files = new Map([
      [
        'nixie.yaml',
        new TextEncoder().encode(
          `format: ${format}\nprompts:\n  writer: 42\n  consolidator: [1]\n`,
        ),
      ],
      ['persona.md', new TextEncoder().encode('# Persona\n')],
    ]);

    const parsed = parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    );

    expect(parsed.retiredPromptKeys).toStrictEqual(['prompts.writer', 'prompts.consolidator']);
  },
);

test('it still refuses an unknown prompt key beside a retired one, and names only the unknown key', () => {
  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 3\nprompts:\n  writer: {}\n  greeter: {}\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrow(/^(?!.*writer).*greeter/u);
});

test('it refuses the whole seed when a section reports a fault that refuses', () => {
  definitionSections.set([
    {
      ...buildStubSection(),
      parse: () => ({
        value: null,
        problems: [],
        refusals: [{ path: 'extras/extras.yaml', reason: 'the count is no number' }],
        paths: new Set<string>(),
      }),
    },
  ]);

  onTestFinished(() => {
    definitionSections.set([]);
  });

  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 5\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['extras/extras.yaml', new TextEncoder().encode('count: 5\n')],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrow('extras/extras.yaml');
});

test('it refuses a file under a section that is not UTF-8 text when the section refuses unreadable files', () => {
  definitionSections.set([{ ...buildStubSection(), refusesUnreadable: true }]);

  onTestFinished(() => {
    definitionSections.set([]);
  });

  const files = new Map([
    ['nixie.yaml', new TextEncoder().encode('format: 5\n')],
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['extras/extras.yaml', new Uint8Array([0xff])],
  ]);

  expect(() =>
    parseDefinitions(
      { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
      buildTestTaskSeed(),
    ),
  ).toThrowWithMessage(Error, 'extras/extras.yaml: the file is not UTF-8 text');
});

function setupTest() {
  return {
    parse: (extra: Record<string, string>) => {
      const files = new Map(
        Object.entries({ 'nixie.yaml': 'format: 7\n', 'persona.md': '# Persona\n', ...extra }).map(
          ([path, text]) => [path, new TextEncoder().encode(text)],
        ),
      );

      return parseDefinitions(
        { contentHash: 'c', files, revision: 'r', repository: null, skipped: [] },
        buildTestTaskSeed(),
      );
    },
  };
}

test('it reads a rule that lists tools by their old names as the rule with the new names, and warns once for each old name', () => {
  const ctx = setupTest();

  const parsed = ctx.parse({
    'rules/web.yaml':
      'allow-web:\n  outcome: allow\n  tools: [web_fetch, search, web.fetch, tasks.list/sandbox]\n',
  });

  expect(parsed.rules).toMatchObject([
    { rule: { id: 'allow-web', tools: ['task.list/sandbox', 'web.fetch', 'web.search'] } },
  ]);

  expect(parsed.toolRenames).toStrictEqual([
    { kind: 'tool_renamed', path: 'rules/web.yaml', from: 'search', to: 'web.search' },
    {
      kind: 'tool_renamed',
      path: 'rules/web.yaml',
      from: 'tasks.list/sandbox',
      to: 'task.list/sandbox',
    },
    { kind: 'tool_renamed', path: 'rules/web.yaml', from: 'web_fetch', to: 'web.fetch' },
  ]);
});

test('it gives a rule with old tool names the form, and so the hash, of the same rule with the new names', () => {
  const ctx = setupTest();

  const old = ctx.parse({
    'rules/web.yaml': 'allow-web:\n  outcome: allow\n  tools: [web_fetch, search]\n',
  });

  const current = ctx.parse({
    'rules/web.yaml': 'allow-web:\n  outcome: allow\n  tools: [web.search, web.fetch]\n',
  });

  expect(old.rules.map((entry) => entry.rule)).toStrictEqual(
    current.rules.map((entry) => entry.rule),
  );

  expect(current.toolRenames).toStrictEqual([]);
});

test('it warns that a condition names a tool by its old name, and leaves the condition as written', () => {
  const ctx = setupTest();

  const parsed = ctx.parse({
    'rules/web.yaml':
      'ask-web:\n  outcome: ask\n  note: Ask before a fetch.\n  cel: \'tool == "web_fetch"\'\n',
  });

  expect(parsed.rules).toMatchObject([{ rule: { cel: 'tool == "web_fetch"' } }]);

  expect(parsed.toolRenames).toStrictEqual([
    {
      kind: 'condition_names_renamed_tool',
      path: 'rules/web.yaml',
      ruleID: 'ask-web',
      from: 'web_fetch',
      to: 'web.fetch',
    },
  ]);
});

test('it reads an effects override of a tool by its old name as the override of the new name, with a warning', () => {
  const ctx = setupTest();

  const parsed = ctx.parse({
    'effects/web.yaml': 'tasks.list:\n  add: [write]\ntime.now:\n  add: [write]\n',
  });

  expect([...parsed.effects.keys()]).toStrictEqual(['task.list', 'time.now']);

  expect(parsed.toolRenames).toStrictEqual([
    { kind: 'tool_renamed', path: 'effects/web.yaml', from: 'tasks.list', to: 'task.list' },
  ]);
});

test('it names the file that holds an old-name override in its warning, even when an earlier file names the tool in a comment', () => {
  const ctx = setupTest();

  const parsed = ctx.parse({
    'effects/a.yaml': '# tasks.list is overridden in b.yaml\ntime.now:\n  add: [write]\n',
    'effects/b.yaml': 'tasks.list:\n  add: [write]\n',
  });

  expect(parsed.toolRenames).toStrictEqual([
    { kind: 'tool_renamed', path: 'effects/b.yaml', from: 'tasks.list', to: 'task.list' },
  ]);
});

test('it reads a budget file that counts an old tool as the budget of the renamed tool, with a warning', () => {
  const ctx = setupTest();

  const parsed = ctx.parse({
    'budgets/search.yaml':
      'search-day:\n  counts: tool:search\n  limit: 8\n  period: day\nmy-cap:\n  counts: tool:listen\n  limit: 2\n  period: day\n',
  });

  expect(parsed.budgets.map((budget) => [budget.id, budget.counts])).toStrictEqual([
    ['my-cap', 'tool:audio.listen'],
    ['web.search-day', 'tool:web.search'],
  ]);

  expect(parsed.toolRenames).toStrictEqual([
    { kind: 'tool_renamed', path: 'budgets/search.yaml', from: 'listen', to: 'audio.listen' },
    { kind: 'tool_renamed', path: 'budgets/search.yaml', from: 'search', to: 'web.search' },
  ]);
});

test('it keeps both budgets when a renamed budget would take the ID of one that holds it', () => {
  const ctx = setupTest();

  const parsed = ctx.parse({
    'budgets/search.yaml':
      'search-day:\n  counts: tool:search\n  limit: 8\n  period: day\nweb.search-day:\n  counts: spend\n  limit: 3\n  period: day\n',
  });

  expect(parsed.budgets.map((budget) => [budget.id, budget.counts])).toStrictEqual([
    ['search-day', 'tool:web.search'],
    ['web.search-day', 'spend'],
  ]);
});
