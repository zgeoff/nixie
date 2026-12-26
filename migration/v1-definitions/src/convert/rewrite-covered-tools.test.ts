import { expect, test } from 'bun:test';
import { rewriteCoveredTools } from './rewrite-covered-tools.ts';

test.each([
  ['a v1 name', 'covered-tools: [notebook.write]', 'covered-tools: [notebook_write]', []],
  [
    "the name v1's model saw",
    'covered-tools: [mcp__nixie__reminder_set]',
    'covered-tools: [reminders_set]',
    [],
  ],
  [
    'the proposal tools',
    'covered-tools: [proposal.list_pending, mcp__nixie__proposal_withdraw]',
    'covered-tools: [proposals_list, proposals_withdraw]',
    [],
  ],
  [
    'a block list',
    'covered-tools:\n  - time.now\n  - notebook_read',
    'covered-tools: [time_now, notebook_read]',
    [],
  ],
  [
    'a name with no tool in this release',
    'covered-tools: [notebook.write, wallet.pay]',
    'covered-tools: [notebook_write]',
    ['wallet.pay'],
  ],
  [
    'the skill tools',
    'covered-tools: [skill.write, mcp__nixie__skill_edit, skill.retire]',
    'covered-tools: [skills_write, skills_edit, skills_retire]',
    [],
  ],
  [
    'tools that moved to another area',
    'covered-tools: [task.close, log.read_image, file.send, memory.retopic]',
    'covered-tools: [tasks_stop, files_look, files_send, memory_edit]',
    [],
  ],
  [
    'two v1 names for one tool',
    'covered-tools: [memory.pin, memory.unpin]',
    'covered-tools: [memory_pin]',
    [],
  ],
])('it rewrites %s to the tool this release offers', (_case, before, after, dropped) => {
  const text = `---\nname: garden\ndescription: Plans a bed.\n${before}\n---\nWater.\n`;

  expect(rewriteCoveredTools(text)).toStrictEqual({
    text: `---\nname: garden\ndescription: Plans a bed.\n${after}\n---\nWater.\n`,
    dropped,
  });
});

test.each([
  [
    'names this release already uses',
    '---\nname: garden\ncovered-tools: [time_now]\n---\nWater.\n',
  ],
  ['no covered-tools', '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n'],
  ['no frontmatter', 'Water the beds.\n'],
])('it leaves a skill with %s as it is', (_case, text) => {
  expect(rewriteCoveredTools(text)).toStrictEqual({ text, dropped: [] });
});

test.each([
  [
    'items at column 0',
    'covered-tools:\n- memory.remember\n- time.now\ndescription: Plans a bed.\n',
  ],
  [
    'a comment line between items at column 0',
    'covered-tools:\n- memory.remember\n# keep\n- time.now\ndescription: Plans a bed.\n',
  ],
  [
    'a blank line between items at column 0',
    'covered-tools:\n- memory.remember\n\n- time.now\ndescription: Plans a bed.\n',
  ],
  [
    'an indented comment between indented items',
    'covered-tools:\n  - memory.remember\n  # keep\n  - time.now\ndescription: Plans a bed.\n',
  ],
  [
    'a blank line between indented items',
    'covered-tools:\n  - memory.remember\n\n  - time.now\ndescription: Plans a bed.\n',
  ],
])('it rewrites a block list with %s, keeping the key after it', (_case, entries) => {
  const rewritten = rewriteCoveredTools(`---\nname: garden\n${entries}---\nWater.\n`);

  expect(rewritten).toStrictEqual({
    text: '---\nname: garden\ncovered-tools: [memory_remember, time_now]\ndescription: Plans a bed.\n---\nWater.\n',
    dropped: [],
  });
});

test.each([
  [
    'is not on a line of its own',
    '"covered-tools": [time.now]\ndescription: Plans a bed.\n',
    'covered-tools:\n  - time_now\ndescription: Plans a bed.\n',
  ],
  [
    'runs into a key that starts with a dash',
    'covered-tools: [time.now]\n-season: spring\n',
    'covered-tools:\n  - time_now\n"-season": spring\n',
  ],
])('it writes the frontmatter again from its fields when the entry %s', (_case, before, after) => {
  expect(rewriteCoveredTools(`---\nname: garden\n${before}---\nWater.\n`)).toStrictEqual({
    text: `---\nname: garden\n${after}---\nWater.\n`,
    dropped: [],
  });
});
