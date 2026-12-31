import { expect, test } from 'bun:test';
import { describeSync } from './describe-sync.ts';

test.each([
  {
    eventID: 'fig',
    migrated: [],
    line: "plot.entries can't read event fig: it holds blight",
  },
  { eventID: null, migrated: [], line: 'plot.entries failed to rebuild: it holds blight' },
  {
    eventID: 'fig',
    migrated: ['plot.first', 'plot.second'],
    line: "plot.entries can't read event fig after the event migrations plot.first, plot.second. Every event is as it was",
  },
  {
    eventID: null,
    migrated: ['plot.first'],
    line: 'plot.entries failed to rebuild after the event migrations plot.first. Every event is as it was',
  },
])('it says "$line"', (row) => {
  const line = describeSync(
    {
      kind: 'failed',
      owner: 'plot',
      name: 'entries',
      eventID: row.eventID,
      detail: 'it holds blight',
    },
    row.migrated,
  );

  expect(line).toBe(row.line);
});
