import { expect, test } from 'bun:test';
import { startAssistantHost } from './start-assistant-host.ts';

test('it words a nudge as a reminder of the time and what it is about', async () => {
  const ctx = await startAssistantHost();

  ctx.script({ text: 'Noted.' });

  await ctx.remind('Water the beans.', ctx.startMs, ctx.startMs);

  const input = ctx.readLastInput();

  expect(input).toMatch(
    /^<system-message type="reminder"[^>]*>\nIt is 2027-03-02T18:00:00\+00:00 \(Tuesday\)\. Remember: <tool-result source="untrusted"[^>]*>\nWater the beans\.\n/u,
  );
});
