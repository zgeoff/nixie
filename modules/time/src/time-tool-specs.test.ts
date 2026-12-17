import { expect, test } from 'bun:test';
import { TIME_TOOL_SPECS } from './time-tool-specs.ts';

test("it names no source for a time reading, which holds no one's words", () => {
  expect(TIME_TOOL_SPECS.map((spec) => [spec.name, spec.sources?.({ nowMs: 1 })])).toStrictEqual([
    ['time_now', []],
  ]);
});
