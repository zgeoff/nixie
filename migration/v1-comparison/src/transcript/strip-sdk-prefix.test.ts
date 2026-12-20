import { expect, test } from 'bun:test';
import { stripSDKPrefix } from './strip-sdk-prefix.ts';

test.each([
  { name: 'mcp__nixie__time_now', stripped: 'time_now' },
  { name: 'time_now', stripped: 'time_now' },
  { name: 'garden_mcp__nixie__water', stripped: 'garden_mcp__nixie__water' },
  { name: 'mcp__nixie__mcp__nixie__water', stripped: 'mcp__nixie__water' },
])('#stripSDKPrefix turns $name into $stripped', (row) => {
  expect(stripSDKPrefix(row.name)).toBe(row.stripped);
});
