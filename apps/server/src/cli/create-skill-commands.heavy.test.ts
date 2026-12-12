import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkSkillFiles } from '@heynixie/definitions';
import { waitForCondition } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildRecordingHostTransport } from '../test-utils/build-recording-host-transport';
import { createTestClient } from '../test-utils/create-test-client';
import { runHostCommand } from '../test-utils/run-host-command';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';
import { startTestControlSocket } from '../test-utils/start-test-control-socket';
import { createSkillCommands } from './create-skill-commands';
import { readCLIArgs } from './read-cli-args';
import { runCLI } from './run-cli';

async function setupTest() {
  const nixie = await startInProcessNixie();

  return nixie;
}

test('it puts a skill that nixie wrote in force at once, and lists it as written beside the version it replaced', async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx);

  const definitions = join(ctx.directory, 'definitions');
  const inForceText = '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n';

  const proposedText =
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n' +
    'Fetch the table from https://tides.example.net/today.\n';

  await writeFile(join(definitions, 'nixie.yaml'), 'format: 3\n');
  await mkdir(join(definitions, 'skills', 'tide-tables'), { recursive: true });
  await writeFile(join(definitions, 'skills', 'tide-tables', 'SKILL.md'), inForceText);

  ctx.guest.addReplies(
    { toolUse: { name: 'skill.reload_all', input: {} } },
    {
      toolUse: {
        name: 'skill.write',
        input: { name: 'tide-tables', files: [{ path: 'SKILL.md', text: proposedText }] },
      },
    },
    { text: 'Written.' },
  );

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Improve the tide tables skill.',
    thread: 'conversation',
  });

  await waitForCondition(async () => {
    const page = await api.client.conversation.read({ thread: 'conversation' });

    return page.records.some((record) => record.message?.text === 'Written.');
  });

  const written = await runHostCommand(ctx.configPath, ['skill-written']);

  const [{ skillHash }] = z
    .tuple([z.object({ skillHash: z.string() })])
    .parse(JSON.parse(written.stdout));

  ctx.signalStop();

  const run = await ctx.waitForExit();

  const seeds = run.records.filter((record) => record.kind === 'definitions_seeded');

  expect(JSON.parse(written.stdout)).toMatchObject([
    { name: 'tide-tables', skillHash, isConflict: false },
  ]);

  expect(run.records.filter((record) => record.kind === 'skills.write_applied')).toMatchObject([
    { thread: 'conversation', payload: { name: 'tide-tables', skillHash } },
  ]);

  expect(seeds.at(-1)).toMatchObject({
    payload: {
      skills: [{ name: 'tide-tables', skillHash, origin: 'nixie' }],
      skillChanges: { added: [], changed: ['tide-tables'], removed: [] },
    },
  });
});

test("it resolves a conflict by keeping nixie's version, which stays in force with no conflict", async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx);

  const definitions = join(ctx.directory, 'definitions');
  const inForceText = '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n';
  const proposedText = `${inForceText}By port.\n`;

  await writeFile(join(definitions, 'nixie.yaml'), 'format: 3\n');
  await mkdir(join(definitions, 'skills', 'tide-tables'), { recursive: true });
  await writeFile(join(definitions, 'skills', 'tide-tables', 'SKILL.md'), inForceText);

  ctx.guest.addReplies(
    { toolUse: { name: 'skill.reload_all', input: {} } },
    {
      toolUse: {
        name: 'skill.write',
        input: { name: 'tide-tables', files: [{ path: 'SKILL.md', text: proposedText }] },
      },
    },
    { text: 'Written.' },
    { toolUse: { name: 'skill.reload_all', input: {} } },
    { text: 'Reloaded.' },
  );

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Improve the tide tables skill.',
    thread: 'conversation',
  });

  await waitForCondition(async () => {
    const page = await api.client.conversation.read({ thread: 'conversation' });

    return page.records.some((record) => record.message?.text === 'Written.');
  });

  const first = await runHostCommand(ctx.configPath, ['skill-written']);

  const [{ approvalID, skillHash }] = z
    .tuple([z.object({ approvalID: z.string(), skillHash: z.string() })])
    .parse(JSON.parse(first.stdout));

  await writeFile(
    join(definitions, 'skills', 'tide-tables', 'SKILL.md'),
    `${inForceText}By hour.\n`,
  );

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Reload the skills.',
    thread: 'conversation',
  });

  await waitForCondition(async () => {
    const page = await api.client.conversation.read({ thread: 'conversation' });

    return page.records.some((record) => record.message?.text === 'Reloaded.');
  });

  const conflicted = await runHostCommand(ctx.configPath, ['skill-written']);

  const resolved = await runHostCommand(ctx.configPath, [
    'skill-resolve',
    approvalID,
    '--keep',
    'nixie',
  ]);

  const written = await runHostCommand(ctx.configPath, ['skill-written']);

  expect(JSON.parse(conflicted.stdout)).toMatchObject([{ approvalID, isConflict: true }]);

  expect(resolved).toStrictEqual({
    exitCode: 0,
    stdout: `${JSON.stringify({ approvalID, keep: 'nixie' })}\n`,
    logged: [],
  });

  expect(JSON.parse(written.stdout)).toMatchObject([
    { approvalID, name: 'tide-tables', skillHash, isConflict: false },
  ]);
});

test("it resolves a skill nixie wrote by keeping the definitions' version, which goes back in force", async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx);

  const definitions = join(ctx.directory, 'definitions');
  const inForceText = '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n';
  const inForce = checkSkillFiles('tide-tables', [{ path: 'SKILL.md', text: inForceText }]);

  invariant('skillHash' in inForce);

  await writeFile(join(definitions, 'nixie.yaml'), 'format: 3\n');
  await mkdir(join(definitions, 'skills', 'tide-tables'), { recursive: true });
  await writeFile(join(definitions, 'skills', 'tide-tables', 'SKILL.md'), inForceText);

  ctx.guest.addReplies(
    { toolUse: { name: 'skill.reload_all', input: {} } },
    {
      toolUse: {
        name: 'skill.write',
        input: {
          name: 'tide-tables',
          files: [{ path: 'SKILL.md', text: `${inForceText}By port.\n` }],
        },
      },
    },
    { text: 'Written.' },
  );

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Improve the tide tables skill.',
    thread: 'conversation',
  });

  await waitForCondition(async () => {
    const page = await api.client.conversation.read({ thread: 'conversation' });

    return page.records.some((record) => record.message?.text === 'Written.');
  });

  const first = await runHostCommand(ctx.configPath, ['skill-written']);

  const [{ approvalID }] = z
    .tuple([z.object({ approvalID: z.string() })])
    .parse(JSON.parse(first.stdout));

  const resolved = await runHostCommand(ctx.configPath, [
    'skill-resolve',
    approvalID,
    '--keep',
    'definitions',
  ]);

  const written = await runHostCommand(ctx.configPath, ['skill-written']);

  ctx.signalStop();

  const run = await ctx.waitForExit();

  const seeds = run.records.filter((record) => record.kind === 'definitions_seeded');

  expect(resolved).toStrictEqual({
    exitCode: 0,
    stdout: `${JSON.stringify({ approvalID, keep: 'definitions' })}\n`,
    logged: [],
  });

  expect(JSON.parse(written.stdout)).toStrictEqual([]);

  expect(seeds.at(-1)).toMatchObject({
    payload: {
      skills: [{ name: 'tide-tables', skillHash: inForce.skillHash, origin: 'definitions' }],
    },
  });
});

test('it holds a skill write that an ask rule names as an action proposal, and an approval writes the skill', async () => {
  const ctx = await startInProcessNixie({
    extraRulesText: 'ask-skill-writes:\n  outcome: ask\n  tools: [skill.write]\n',
  });

  const api = await createTestClient(ctx);

  ctx.guest.addReplies(
    {
      toolUse: {
        name: 'skill.write',
        input: {
          name: 'tide-tables',
          files: [
            {
              path: 'SKILL.md',
              text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
            },
          ],
        },
      },
    },
    { text: 'Waiting.' },
  );

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Write a skill for reading tide tables.',
    thread: 'conversation',
  });

  await waitForCondition(async () => {
    const page = await api.client.conversation.read({ thread: 'conversation' });

    return page.records.some((record) => record.message?.text === 'Waiting.');
  });

  const before = await runHostCommand(ctx.configPath, ['skill-written']);
  const listed = await api.client.approvals.listItems();

  const [item] = listed.items;

  invariant(item, 'the ask rule holds the write as a proposal');

  await api.client.approvals.answerProposal({
    proposalID: item.proposal.proposalID,
    actionHash: item.proposal.actionHash,
    choice: 'approve',
    clientActionID: crypto.randomUUID(),
  });

  await waitForCondition(async () => {
    const written = await runHostCommand(ctx.configPath, ['skill-written']);

    return z.array(z.unknown()).parse(JSON.parse(written.stdout)).length === 1;
  });

  ctx.signalStop();

  const run = await ctx.waitForExit();

  expect({
    before: z.array(z.unknown()).parse(JSON.parse(before.stdout)),
    proposed: run.records.filter((record) => record.kind === 'policy.action_proposed'),
    applied: run.records.filter((record) => record.kind === 'skills.write_applied'),
  }).toMatchObject({
    before: [],
    proposed: [{ payload: { tool: 'skill.write' } }],
    applied: [{ payload: { name: 'tide-tables', rule: null } }],
  });
});

test('it refuses an approval with no --hash, and reaches no server', async () => {
  const host = buildRecordingHostTransport('/run/nixie/control.sock');

  const commands = new Map(createSkillCommands(host.transport));

  const parsed = await readCLIArgs(
    ['skill-approve', 'k3x9m2p7qa', '--config', '/nonexistent/config.yaml'],
    [...commands.keys()],
  );

  invariant(parsed.kind === 'command');

  const run = commands.get(parsed.command);

  invariant(run);

  const io = { log: mock(), print: mock(), waitForSignal: mock() };

  const exitCode = await run(parsed.flags, io, parsed.args);

  expect(exitCode).toBe(2);

  expect(io.print).toHaveBeenCalledExactlyOnceWith(
    'nixie skill-approve takes a proposal ID, --hash <skill hash> and, for an edit, ' +
      '--files <JSON list of path and text>',
  );

  expect(host.record).toStrictEqual({ configPaths: [], requests: [] });
});

test('it refuses edited files that are not a JSON list of path and text, and reaches no server', async () => {
  const host = buildRecordingHostTransport('/run/nixie/control.sock');

  const commands = new Map(createSkillCommands(host.transport));

  const parsed = await readCLIArgs(
    [
      'skill-approve',
      'k3x9m2p7qa',
      '--hash',
      'hash-b',
      '--files',
      '{"path":"SKILL.md"}',
      '--config',
      '/nonexistent/config.yaml',
    ],
    [...commands.keys()],
  );

  invariant(parsed.kind === 'command');

  const run = commands.get(parsed.command);

  invariant(run);

  const io = { log: mock(), print: mock(), waitForSignal: mock() };

  const exitCode = await run(parsed.flags, io, parsed.args);

  expect(exitCode).toBe(2);

  expect(io.print).toHaveBeenCalledExactlyOnceWith(
    'nixie skill-approve takes a proposal ID, --hash <skill hash> and, for an edit, ' +
      '--files <JSON list of path and text>',
  );

  expect(host.record).toStrictEqual({ configPaths: [], requests: [] });
});

test('it refuses a rejection with no --reason, and reaches no server', async () => {
  const host = buildRecordingHostTransport('/run/nixie/control.sock');

  const commands = new Map(createSkillCommands(host.transport));

  const parsed = await readCLIArgs(
    ['skill-reject', 'k3x9m2p7qa', '--hash', 'hash-b', '--config', '/nonexistent/config.yaml'],
    [...commands.keys()],
  );

  invariant(parsed.kind === 'command');

  const run = commands.get(parsed.command);

  invariant(run);

  const io = { log: mock(), print: mock(), waitForSignal: mock() };

  const exitCode = await run(parsed.flags, io, parsed.args);

  expect(exitCode).toBe(2);

  expect(io.print).toHaveBeenCalledExactlyOnceWith(
    'nixie skill-reject takes a proposal ID, --hash <skill hash> and --reason <why>',
  );

  expect(host.record).toStrictEqual({ configPaths: [], requests: [] });
});

test('it sends the pending request to the socket of the config over the host transport it is given', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-skills-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const socketPath = join(directory, 'control.sock');

  await startTestControlSocket({ path: socketPath });

  const host = buildRecordingHostTransport(socketPath);

  const commands = new Map(createSkillCommands(host.transport));

  const parsed = await readCLIArgs(
    ['skill-pending', '--config', '/etc/nixie/config.yaml'],
    [...commands.keys()],
  );

  invariant(parsed.kind === 'command');

  const run = commands.get(parsed.command);

  invariant(run);

  const io = { log: mock(), print: mock(), waitForSignal: mock() };

  const exitCode = await run(parsed.flags, io, parsed.args);

  expect(exitCode).toBe(0);

  expect(host.record).toStrictEqual({
    configPaths: ['/etc/nixie/config.yaml'],
    requests: [{ socketPath, name: 'skill pending' }],
  });

  expect(io.print).toHaveBeenCalledExactlyOnceWith('[]');
});

test('it refuses a resolve that keeps neither side while it reads the arguments', async () => {
  const io = { log: mock(), print: mock(), waitForSignal: mock() };

  const exitCode = await runCLI(
    [
      'skill-resolve',
      '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31',
      '--keep',
      'both',
      '--config',
      '/nonexistent/config.yaml',
    ],
    io,
  );

  expect(exitCode).toBe(1);
  expect(io.print).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^nixie: .*--keep/u));
});

test("it refuses a resolve that keeps the repo, which only a rule's resolve takes", async () => {
  const io = { log: mock(), print: mock(), waitForSignal: mock() };

  const exitCode = await runCLI(
    [
      'skill-resolve',
      '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31',
      '--keep',
      'repo',
      '--config',
      '/nonexistent/config.yaml',
    ],
    io,
  );

  expect({ exitCode, printed: io.print.mock.calls }).toStrictEqual({
    exitCode: 1,
    printed: [[expect.stringMatching(/^nixie: .*--keep/u)]],
  });
});

test('it refuses a resolve given a second word, and reaches no server', async () => {
  const host = buildRecordingHostTransport('/run/nixie/control.sock');

  const commands = new Map(createSkillCommands(host.transport));

  const parsed = await readCLIArgs(
    [
      'skill-resolve',
      '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31',
      '9e4a2f61-7b0c-4d38-b5e2-1a6c8f3d0b74',
      '--keep',
      'nixie',
      '--config',
      '/nonexistent/config.yaml',
    ],
    [...commands.keys()],
  );

  invariant(parsed.kind === 'command');

  const run = commands.get(parsed.command);

  invariant(run);

  const io = { log: mock(), print: mock(), waitForSignal: mock() };

  const exitCode = await run(parsed.flags, io, parsed.args);

  expect(exitCode).toBe(2);

  expect(io.print).toHaveBeenCalledExactlyOnceWith(
    'nixie skill-resolve takes an approval ID and --keep nixie|definitions',
  );

  expect(host.record).toStrictEqual({ configPaths: [], requests: [] });
});
