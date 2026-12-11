import { expect, test } from 'bun:test';
import type { JSONObject } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { buildMemoryTools } from '@heynixie/memory';
import { startTestMemory } from '@heynixie/memory/test-utils';
import { deriveJSONSchema } from '@heynixie/tools/definition';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import { z } from 'zod';
import { buildMandateDescription, buildMandateTool } from './build-mandate-tool';
import { memoryRuleArguments } from './memory-rule-arguments';

interface NamedArgument {
  isDeclared: boolean;
  isNamed: boolean;
}

async function setupTest(maxHours = 24) {
  const started = await startTestLog();

  const tool = buildMandateTool({
    context: {
      log: started.log,
      clock: started.clock,
      definitions: () => ({ snapshotHash: 'snapshot-1' }),
    },
    maxHours,
    defaultZone: 'Australia/Sydney',

    // the vault holds one group, household, under this short ID
    readVaultGroupShortIDs: (_tx, names) =>
      Promise.resolve(
        new Map(names.filter((name) => name === 'household').map((name) => [name, 'k3m9q2x7wa'])),
      ),
  });

  const call = (input: JSONObject, thread = 'conversation') =>
    tool.run(
      { callID: 'call-1', tool: 'rule.propose_mandate', input, toolUseID: null },
      buildMockToolContext({ run: { thread, logThread: thread } }),
    );

  const readProposedThreads = async () => {
    const entries = await readRecords(started.log, {
      afterSequence: 0,
      kinds: ['proposals.proposed'],
    });

    return entries.map((entry) => entry.record.thread);
  };

  return { ...started, tool, call, readProposedThreads };
}

test('it declares the note effect, which only writes a proposal', async () => {
  const ctx = await setupTest();

  expect(ctx.tool.declaration.effects).toStrictEqual(['note']);
});

test('it writes a pending proposal and returns what the owner will see on the card', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.call({
    title: 'Full authority over my calendar invites',
    rules: [{ outcome: 'allow', tools: ['calendar.respond', 'calendar.invite'] }],
  });

  expect(outcome).toMatchObject({
    status: 'ok',
    result: {
      status: 'pending',
      proposalID: expect.any(String),
      mandateID: expect.any(String),
      expires: expect.stringMatching(/Z$/u),
      sentences: [
        '**Allow** `calendar.invite` or `calendar.respond`, until 2026-10-16T13:00:00.000Z.',
      ],
    },
  });
});

test("it writes no proposal when the calling step's own check refuses", async () => {
  const ctx = await setupTest();

  const outcome = await ctx.tool
    .run(
      {
        callID: 'call-1',
        tool: 'rule.propose_mandate',
        input: {
          title: 'Full authority over my calendar invites',
          rules: [{ outcome: 'allow', tools: ['calendar.respond'] }],
        },
        toolUseID: null,
      },
      buildMockToolContext({
        run: {
          requireUncut: () =>
            Promise.reject(new Error('a forget finished after the step claimed the task')),
        },
      }),
    )
    .catch((error: unknown) => error);

  expect({ outcome, threads: await ctx.readProposedThreads() }).toStrictEqual({
    outcome: expect.any(Error),
    threads: [],
  });
});

test('it keeps the thread of the task that proposes the mandate on its proposal', async () => {
  const ctx = await setupTest();

  await ctx.call(
    { title: 'Reply to invites', rules: [{ outcome: 'allow', tools: ['calendar.respond'] }] },
    'task-1',
  );

  const threads = await ctx.readProposedThreads();

  expect(threads).toStrictEqual(['task-1']);
});

test('it refuses a mandate with a rule that is not an allow rule', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.call({ title: 'Never mind', rules: [{ outcome: 'deny' }] });

  expect(outcome.status).toBe('error');
});

test('it refuses an expiry in the past', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.call({
    title: 'Too late',
    rules: [{ outcome: 'allow', tools: ['calendar.respond'] }],
    expires: '2000-01-01T00:00:00Z',
  });

  expect(outcome).toStrictEqual({
    status: 'error',
    message: `The mandate was refused: expires_past. now: 2026-10-16T20:00:00+11:00. Propose again with expires after now, or leave expires out for the next midnight.`,
  });
});

test('it stores a rule that names a vault group by its name with the short ID of the group', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.call({
    title: 'Sign in to household accounts',
    rules: [{ outcome: 'allow', tools: ['account.sign_in'], vaultGroups: ['household'] }],
  });

  expect(outcome).toMatchObject({
    status: 'ok',
    result: {
      sentences: [
        '**Allow** `account.sign_in` when the entry sits in the vault group `k3m9q2x7wa`, until 2026-10-16T13:00:00.000Z.',
      ],
    },
  });
});

test('it stores a vault group that only an except block names with the short ID of the group', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.call({
    title: 'Sign in to accounts outside the household',
    rules: [
      { outcome: 'allow', tools: ['account.sign_in'], except: [{ vaultGroups: ['household'] }] },
    ],
  });

  expect(outcome).toMatchObject({
    status: 'ok',
    result: { sentences: [expect.stringContaining('`k3m9q2x7wa`')] },
  });
});

test('it refuses a vault group name that no group holds, and proposes nothing', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.call({
    title: 'Sign in to garden accounts',
    rules: [{ outcome: 'allow', tools: ['account.sign_in'], vaultGroups: ['household', 'garden'] }],
  });

  const threads = await ctx.readProposedThreads();

  expect({ outcome, threads }).toStrictEqual({
    outcome: {
      status: 'error',
      message:
        'The mandate was refused: unknown_vault_group. names: garden. Propose again with only the names of groups the vault holds.',
    },
    threads: [],
  });
});

test('it refuses a vault group given by anything but a group name', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.call({
    title: 'Sign in by group ID',
    rules: [
      {
        outcome: 'allow',
        tools: ['account.sign_in'],
        vaultGroups: ['8C6F1B2E-4D2A-4C1B-9A7E-2F3D4B5C6A7E'],
      },
    ],
  });

  expect(outcome.status).toBe('error');
});

test('it refuses an expiry beyond the longest mandate and names the latest end', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.call({
    title: 'Too long',
    rules: [{ outcome: 'allow', tools: ['calendar.respond'] }],
    expires: '2100-01-01T00:00:00Z',
  });

  expect(outcome).toStrictEqual({
    status: 'error',
    message: `The mandate was refused: expires_beyond_max. maxHours: 24. latestExpiry: 2026-10-17T20:00:00+11:00. Propose again with expires at or before latestExpiry.`,
  });
});

test('it states the longest mandate that the setting allows in its description', async () => {
  const ctx = await setupTest(6);

  expect(ctx.tool.description).toInclude(
    'A mandate lasts at most 6 hours, and ends at the next midnight when expires is left out.',
  );
});

test('it lists in memoryGaps the memory writes that a rule will not cover', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.call({
    title: 'Tidy my memory',
    rules: [
      { outcome: 'allow', tools: ['memory.edit', 'memory.retire'] },
      { outcome: 'allow', tools: ['calendar.respond'] },
    ],
  });

  expect(outcome).toMatchObject({
    status: 'ok',
    result: {
      memoryGaps: [
        {
          rule: 1,
          uncovered: expect.arrayContaining([
            'a new fact',
            'a new self-note',
            'a self-note text edit',
            'a pin',
          ]),
        },
      ],
    },
  });
});

test('it leaves memoryGaps empty for a rule that reaches no memory tool', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.call({
    title: 'Calendar only',
    rules: [{ outcome: 'allow', tools: ['calendar.respond'] }],
  });

  expect(outcome).toMatchObject({ status: 'ok', result: { memoryGaps: [] } });
});

test('it leaves a photo write out of memoryGaps for a rule that checks an image argument', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.call({
    title: 'Memory from photos',
    rules: [
      {
        outcome: 'allow',
        effects: ['memory_write'],
        checks: [{ arg: 'image.eventID', op: 'matches', value: '*' }],
      },
    ],
  });

  const gap = z.object({ rule: z.number(), uncovered: z.array(z.string()) });
  const result = z.object({ memoryGaps: z.array(gap) });
  const gaps = z.object({ status: z.literal('ok'), result }).parse(outcome).result.memoryGaps;

  expect(gaps).toHaveLength(1);
  expect(gaps[0]?.uncovered).not.toContain('a write from a photo');
});

test('it names in its description each argument of a memory tool that a rule can check', async () => {
  const memory = await startTestMemory();

  const tools = buildMemoryTools(memory.store, {
    clock: { now: () => Date.now() },
    ownerName: 'the owner',
    defaultZone: 'UTC',
  });

  const named = Object.entries(memoryRuleArguments).map(([toolName, names]) => {
    const tool = tools.find((candidate) => candidate.name === toolName);
    const input = tool === undefined ? undefined : deriveJSONSchema(tool.input, 'input');
    const properties = z.object({ properties: z.record(z.string(), z.unknown()) }).parse(input);

    return names.map((name) => ({
      toolName,
      name,
      isDeclared:
        name === 'subject' || Object.hasOwn(properties.properties, name.split('.')[0] ?? ''),
      isNamed:
        buildMandateDescription(24).includes(`${toolName}: `) &&
        buildMandateDescription(24).includes(name),
    }));
  });

  const entries: NamedArgument[] = named.flat();

  expect(entries).toSatisfyAll((entry: NamedArgument) => entry.isDeclared && entry.isNamed);
});

test('it describes the memory example and says that a rule by tool name and one by effect agree', () => {
  expect(buildMandateDescription(24)).toInclude('memory_write');
  expect(buildMandateDescription(24)).toInclude('subject eq self');
  expect(buildMandateDescription(24)).toInclude('memory tidy-up');
});
