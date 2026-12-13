import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createMockGitHubRepo,
  githubAPIURL,
  githubStore,
  readMockFiles,
  writeMockBranchFile,
} from '@heynixie/definitions-repo-github/mocks';
import { waitForCondition } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { readCLIArgs } from '../cli/read-cli-args';
import { buildRecordingHostTransport } from '../test-utils/build-recording-host-transport';
import { createTestClient } from '../test-utils/create-test-client';
import { runHostCommand } from '../test-utils/run-host-command';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';
import { startTestControlSocket } from '../test-utils/start-test-control-socket';
import { createPromptCommands } from './create-prompt-commands';

async function setupTest() {
  await createMockGitHubRepo({ repository: 'harbour/definitions', base: 'main', token: 'token-a' });

  await writeMockBranchFile({
    repository: 'harbour/definitions',
    branch: 'main',
    path: 'nixie.yaml',
    text: 'format: 3\n',
  });

  await writeMockBranchFile({
    repository: 'harbour/definitions',
    branch: 'main',
    path: 'persona.md',
    text: 'You are nixie.\n',
  });

  const nixie = await startInProcessNixie({
    extraDefinitions: [
      'export:',
      '  repository: harbour/definitions',
      `  api_url: ${githubAPIURL}`,
    ],
    extraSecrets: ['definitions_export_token: token-a'],
  });

  const api = await createTestClient(nixie);

  return { api, nixie };
}

test('it submits a persona through the configured definitions export without changing the base branch', async () => {
  const ctx = await setupTest();

  ctx.nixie.guest.addReplies(
    {
      toolUse: {
        name: 'prompt.write',
        input: {
          id: 'persona',
          entry: {},
          files: [{ path: 'persona.md', text: 'You love long walks.\n' }],
          reason: 'Mention a favourite pastime.',
        },
      },
    },
    { text: 'I proposed an edit.' },
  );

  await ctx.api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Propose a new line about walks.',
    thread: 'conversation',
  });

  await waitForCondition(() => githubStore.pulls.all().length > 0);

  expect(readMockFiles('harbour/definitions', 'nixie/prompt/persona')).toStrictEqual({
    'nixie.yaml': 'format: 3\n',
    'persona.md': 'You love long walks.\n',
  });

  expect(readMockFiles('harbour/definitions', 'main')).toStrictEqual({
    'nixie.yaml': 'format: 3\n',
    'persona.md': 'You are nixie.\n',
  });
});

test('it opens a pull request at once for a prompt write that the rules allow, with nothing to approve, and the next turn names it', async () => {
  const ctx = await setupTest();

  const nixie = ctx.nixie;
  const api = ctx.api;

  nixie.guest.addReplies(
    {
      toolUse: {
        name: 'prompt.write',
        input: {
          id: 'compaction',
          entry: { safety: 'prompts/compaction-safety.md' },
          files: [
            { path: 'prompts/compaction-safety.md', text: 'Answer with the summary alone.\n' },
          ],
          reason: 'The summaries ramble past the word target.',
        },
      },
    },
    { text: 'Proposed.' },
    { text: 'Noted.' },
  );

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Make the summaries shorter.',
    thread: 'conversation',
  });

  await waitForCondition(async () => {
    const page = await api.client.conversation.read({ thread: 'conversation' });

    return page.records.some((record) => record.message?.text === 'Proposed.');
  });

  await waitForCondition(() => githubStore.pulls.all().length > 0);

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Any news on that?',
    thread: 'conversation',
  });

  await waitForCondition(async () => {
    const page = await api.client.conversation.read({ thread: 'conversation' });

    return page.records.some((record) => record.message?.text === 'Noted.');
  });

  const pending = await runHostCommand(nixie.configPath, ['prompt-pending']);

  expect(JSON.parse(pending.stdout)).toStrictEqual([]);

  expect(readMockFiles('harbour/definitions', 'nixie/prompt/compaction')).toStrictEqual({
    'nixie.yaml':
      'format: 3\nprompts:\n  compaction:\n    safety: "prompts/compaction-safety.md"\n',
    'persona.md': 'You are nixie.\n',
    'prompts/compaction-safety.md': 'Answer with the summary alone.\n',
  });

  expect(nixie.guest.turns.at(-1)?.input).toMatchObject([
    {
      text: expect.stringMatching(
        /opened https:\/\/github\.test\/harbour\/definitions\/pull\/1 with your prompt override [a-z0-9]{10} \(compaction\)\. The override applies after that pull request merges and live is promoted in the definitions repo\./u,
      ),
    },
  ]);
});

test('it sends the pending request to the socket of the config over the host transport it is given', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-prompts-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const socketPath = join(directory, 'control.sock');

  await startTestControlSocket({ path: socketPath });

  const host = buildRecordingHostTransport(socketPath);

  const commands = new Map(createPromptCommands(host.transport));

  const parsed = await readCLIArgs(
    ['prompt-pending', '--config', '/etc/nixie/config.yaml'],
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
    requests: [{ socketPath, name: 'prompt pending' }],
  });

  expect(io.print).toHaveBeenCalledExactlyOnceWith('[]');
});

test('it refuses a prompt approval with no --hash, and reaches no server', async () => {
  const host = buildRecordingHostTransport('/run/nixie/control.sock');

  const commands = new Map(createPromptCommands(host.transport));

  const parsed = await readCLIArgs(['prompt-approve', 'p8w2n4c6ld'], [...commands.keys()]);

  invariant(parsed.kind === 'command');

  const run = commands.get(parsed.command);

  invariant(run);

  const io = { log: mock(), print: mock(), waitForSignal: mock() };

  const exitCode = await run(parsed.flags, io, parsed.args);

  expect(exitCode).toBe(2);

  expect(io.print).toHaveBeenCalledExactlyOnceWith(
    'nixie prompt-approve takes a proposal ID, --hash <proposal hash> and, for an edit, ' +
      '--entry <JSON map of part to file path, and _template> and ' +
      '--files <JSON list of path and text>',
  );

  expect(host.record).toStrictEqual({ configPaths: [], requests: [] });
});

test('it refuses an edited entry that is not a JSON map of strings, and reaches no server', async () => {
  const host = buildRecordingHostTransport('/run/nixie/control.sock');

  const commands = new Map(createPromptCommands(host.transport));

  const parsed = await readCLIArgs(
    ['prompt-approve', 'p8w2n4c6ld', '--hash', 'hash-a', '--entry', '{"safety":3}'],
    [...commands.keys()],
  );

  invariant(parsed.kind === 'command');

  const run = commands.get(parsed.command);

  invariant(run);

  const io = { log: mock(), print: mock(), waitForSignal: mock() };

  const exitCode = await run(parsed.flags, io, parsed.args);

  expect(exitCode).toBe(2);

  expect(io.print).toHaveBeenCalledExactlyOnceWith(
    'nixie prompt-approve takes a proposal ID, --hash <proposal hash> and, for an edit, ' +
      '--entry <JSON map of part to file path, and _template> and ' +
      '--files <JSON list of path and text>',
  );

  expect(host.record).toStrictEqual({ configPaths: [], requests: [] });
});

test('it refuses a prompt rejection with no --reason, and reaches no server', async () => {
  const host = buildRecordingHostTransport('/run/nixie/control.sock');

  const commands = new Map(createPromptCommands(host.transport));

  const parsed = await readCLIArgs(
    ['prompt-reject', 'p8w2n4c6ld', '--hash', 'hash-a'],
    [...commands.keys()],
  );

  invariant(parsed.kind === 'command');

  const run = commands.get(parsed.command);

  invariant(run);

  const io = { log: mock(), print: mock(), waitForSignal: mock() };

  const exitCode = await run(parsed.flags, io, parsed.args);

  expect(exitCode).toBe(2);

  expect(io.print).toHaveBeenCalledExactlyOnceWith(
    'nixie prompt-reject takes a proposal ID, --hash <proposal hash> and --reason <why>',
  );

  expect(host.record).toStrictEqual({ configPaths: [], requests: [] });
});
