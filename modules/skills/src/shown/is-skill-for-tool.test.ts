import { expect, test } from 'bun:test';
import { isSkillForTool } from './is-skill-for-tool';

test.each([
  { label: "nixie's own name", entry: 'web_fetch', tool: 'web_fetch', isFor: true },
  { label: 'the SDK name', entry: 'mcp__nixie__web_fetch', tool: 'web_fetch', isFor: true },
  { label: 'a configured server entry', entry: 'harbour.*', tool: 'harbour.tides', isFor: true },
  {
    label: 'the SDK name of a server tool',
    entry: 'mcp__nixie__harbour_tides',
    tool: 'harbour.tides',
    isFor: true,
  },
  { label: 'an unconfigured server entry', entry: 'ferry.*', tool: 'ferry.times', isFor: false },
  { label: 'another tool', entry: 'web_search', tool: 'web_fetch', isFor: false },
])('it matches a call by $label only when the entry names the tool', (row) => {
  expect(isSkillForTool([row.entry], row.tool, ['harbour'])).toBe(row.isFor);
});
