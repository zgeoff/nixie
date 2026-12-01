import { expect, test } from 'bun:test';
import { pickSkillToolStatus } from './pick-skill-tool-status';

test.each([
  { label: "a built-in tool's own name", name: 'web_fetch', status: 'known' },
  { label: "a built-in tool's SDK name", name: 'mcp__nixie__web_fetch', status: 'known' },
  { label: "a listed server tool's own name", name: 'harbour.tides', status: 'known' },
  { label: "a listed server tool's SDK name", name: 'mcp__nixie__harbour_tides', status: 'known' },
  { label: 'a configured server entry', name: 'harbour.*', status: 'known' },
  { label: 'a name under a server that has not listed', name: 'ferry.times', status: 'unlisted' },
  {
    label: 'an SDK name under a server that has not listed',
    name: 'mcp__nixie__ferry_times',
    status: 'unlisted',
  },
  {
    label: 'a name under a listed server that lacks it',
    name: 'harbour.charts',
    status: 'unknown',
  },
  { label: 'a typo', name: 'web_fecth', status: 'unknown' },
])('it picks $status for $label', (row) => {
  expect(
    pickSkillToolStatus(row.name, {
      toolNames: ['web_fetch', 'harbour.tides'],
      serverIDs: ['harbour', 'ferry'],
    }),
  ).toBe(row.status);
});
