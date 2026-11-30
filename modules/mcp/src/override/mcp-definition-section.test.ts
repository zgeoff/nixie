import { expect, onTestFinished, test } from 'bun:test';
import { buildDefinitionsSnapshot, definitionSections } from '@heynixie/definitions';
import { mcpDefinitionSection } from './mcp-definition-section';

function setupTest() {
  definitionSections.set([mcpDefinitionSection]);

  onTestFinished(() => {
    definitionSections.set([]);
  });

  return {
    override: {
      effects: ['send' as const],
      destinations: ['assignee_email'],
      amount: null,
      content: ['message'],
      reconcile: null,
    },
  };
}

test('it parses the override files of each server and applies them', () => {
  const ctx = setupTest();

  const parsed = mcpDefinitionSection.parse(
    new Map([
      [
        'mcp/tracker.yaml',
        'item_notify:\n  effects: [send]\n  destinations: [assignee_email]\n  content: [message]\n',
      ],
    ]),
  );

  expect([parsed.value, [...parsed.paths], parsed.refusals]).toStrictEqual([
    { tracker: { item_notify: ctx.override } },
    ['mcp/tracker.yaml'],
    undefined,
  ]);
});

test('it leaves a file that is no override file unapplied', () => {
  setupTest();

  const parsed = mcpDefinitionSection.parse(new Map([['mcp/notes.md', '# Notes\n']]));

  expect([parsed.value, [...parsed.paths]]).toStrictEqual([null, []]);
});

test('it refuses when an override file fails to parse', () => {
  setupTest();

  const parsed = mcpDefinitionSection.parse(
    new Map([['mcp/tracker.yaml', 'item_get:\n  effects: []\n']]),
  );

  expect(parsed.refusals?.map((refusal) => refusal.path)).toStrictEqual(['mcp/tracker.yaml']);
});

test('it reads the form back as the overrides it wrote', () => {
  const ctx = setupTest();
  const form = mcpDefinitionSection.toForm({ tracker: { item_notify: ctx.override } });

  expect(mcpDefinitionSection.parseForm({ mcp: form })).toStrictEqual({
    tracker: { item_notify: ctx.override },
  });
});

test('it reads a stored form that holds no overrides as none', () => {
  setupTest();

  expect([
    mcpDefinitionSection.parseForm({}),
    mcpDefinitionSection.parseForm({ mcp: {} }),
  ]).toStrictEqual([null, null]);
});

test('it keeps the overrides in the form and gives a changed override another snapshot hash', () => {
  const ctx = setupTest();

  const base = {
    skills: [],
    conversationSkills: [],
    tasks: [],
    persona: '# Persona\n',
    policy: { rules: [], tools: [] },
    prompts: {},
  };

  const without = buildDefinitionsSnapshot(base);

  const first = buildDefinitionsSnapshot({
    ...base,
    sections: { mcp: { tracker: { item_notify: ctx.override } } },
  });

  const second = buildDefinitionsSnapshot({
    ...base,
    sections: {
      mcp: { tracker: { item_notify: { ...ctx.override, destinations: ['owner_email'] } } },
    },
  });

  expect([
    JSON.parse(first.form),
    without.form.includes('"mcp"'),
    new Set([without.snapshotHash, first.snapshotHash, second.snapshotHash]).size,
  ]).toStrictEqual([
    expect.objectContaining({ mcp: { tracker: { item_notify: ctx.override } } }),
    false,
    3,
  ]);
});

test('it refuses the seed over an override file that is not UTF-8 text', () => {
  setupTest();

  expect(mcpDefinitionSection.refusesUnreadable).toBe(true);
});
