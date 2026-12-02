import { expect, onTestFinished, test } from 'bun:test';
import { readTestActions } from '@heynixie/actions/test-utils';
import { codingConfigSchema } from '@heynixie/coding';
import { buildATCAdapter } from '@heynixie/coding-atc';
import { buildMemoryCursorStore, startFakeATCGateway } from '@heynixie/coding-atc/test-utils';
import { startTestCodingOn } from '@heynixie/coding/test-utils';
import { createResolver } from '@heynixie/credentials';
import { writeTaskControl } from '@heynixie/tasks/task';
import { buildSchemaParser } from '@heynixie/tools/definition';
import invariant from 'tiny-invariant';
import { createServerCoding } from './create-server-coding';

function setupTest() {
  const coding = codingConfigSchema.parse({
    atc: {
      url: 'https://atc.example.net',
      principal: 'service:nixie',
      token: 'deployment:atc_token',
      targets: [{ daemon: 'cloud', target: 'cloud' }],
      defaultTarget: 'cloud/cloud',
    },
  });

  const file = {
    deployment_key: '',
    model_credentials: {},
    connector_credentials: { atc_token: 'atcs_token-value' },
    settings: {},
  };

  return {
    file,
    options: {
      config: { coding, owner: { name: 'your human', pronouns: { they: 'they', their: 'their' } } },
      secrets: {
        resolveCredential: createResolver(file),
        readFileValue: () => 'atcs_token-value',
      },
      log: () => {},
      testGatewayURL: null,
    },
    startATCGateway: async () => {
      const gateway = startFakeATCGateway();

      onTestFinished(() => gateway.stop());

      const adapter = buildATCAdapter({
        url: gateway.url,
        token: gateway.token,
        cursors: buildMemoryCursorStore(),
        targets: [
          { daemon: 'laptop', target: 'local' },
          { daemon: 'cloud', target: 'cloud' },
        ],
        log: () => {},
      });

      const ctx = await startTestCodingOn(adapter);
      const claim = await ctx.claimConversation();

      const joinSession = async (): Promise<string> => {
        const listed = await ctx.callTool(claim, 'coding.list_sessions', {});

        const session = /"id":"(?<id>[^"]+)"/u.exec(JSON.stringify(listed.outcome))?.groups?.['id'];

        const taskID = await ctx.startTask(claim, {
          name: 'Your billing refactor',
          brief: 'Watch for a question.',
          session,
        });

        await ctx.runActions();
        await ctx.runSteps();

        return taskID;
      };

      return { ...ctx, gateway, claim, joinSession };
    },
  };
}

test('it builds no coding runner for a deployment that sets no coding section', () => {
  const ctx = setupTest();

  const coding = createServerCoding({
    ...ctx.options,
    config: { ...ctx.options.config, coding: undefined },
  });

  expect(coding).toBeNull();
});

test('it refuses to start when the config names the atc token and the connector credentials have none', () => {
  const ctx = setupTest();

  const secrets = {
    resolveCredential: createResolver({ ...ctx.file, connector_credentials: {} }),
    readFileValue: () => '',
  };

  expect(() => createServerCoding({ ...ctx.options, secrets })).toThrow(
    'coding.atc.token is deployment:atc_token, and the secrets file has no connector_credentials entry atc_token',
  );
});

test('it builds the runner of the adapter atc, which lists the sessions of a configured target through the test gateway', async () => {
  const ctx = setupTest();
  const gateway = startFakeATCGateway({ token: 'atcs_token-value' });

  onTestFinished(() => gateway.stop());

  gateway.addSession({ id: 'cloud.3f9a1c2e.a', name: 'Billing' });

  const coding = createServerCoding({ ...ctx.options, testGatewayURL: gateway.url });

  const listed = await coding?.adapter.list();

  expect({
    adapter: coding?.adapter.id,
    runner: coding?.runner.definition.key,
    names: listed?.status === 'ok' ? listed.value.map((session) => session.name) : null,
  }).toStrictEqual({ adapter: 'atc', runner: 'atc', names: ['Billing'] });
});

test('it refuses a read of the tasks context before the server binds it', () => {
  const ctx = setupTest();
  const coding = createServerCoding(ctx.options);

  expect(() => coding?.context.tasks).toThrow('the coding runner ran before the server bound');
});

test('#coding.list_sessions lists the sessions of a configured target from the gateway, with a short ID', async () => {
  const base = setupTest();

  const ctx = await base.startATCGateway();

  ctx.gateway.addSession({ id: 'cloud.3f9a1c2e.7c1d0e55', name: 'billing refactor' });

  const listed = await ctx.callTool(ctx.claim, 'coding.list_sessions', {});

  expect(listed.outcome).toStrictEqual({
    status: 'ok',
    result: {
      sessions: [
        {
          id: expect.any(String),
          name: 'billing refactor',
          state: 'running',
          target: 'cloud/cloud',
          cwd: '/work/cloud.3f9a1c2e.7c1d0e55',
          boundTo: null,
        },
      ],
    },
  });
});

test('#coding.list_sessions gives an error outcome with the reason when a configured daemon is not in the gateway registry', async () => {
  const base = setupTest();

  const ctx = await base.startATCGateway();

  ctx.gateway.setDaemonState('missing');

  const listed = await ctx.callTool(ctx.claim, 'coding.list_sessions', {});

  expect(listed.outcome).toStrictEqual({
    status: 'error',
    message: expect.stringContaining('daemon_missing'),
  });
});

test('#coding.start joins a session on the gateway, and binds it', async () => {
  const base = setupTest();

  const ctx = await base.startATCGateway();

  ctx.gateway.addSession({ id: 'cloud.3f9a1c2e.7c1d0e55', name: 'billing refactor' });

  const taskID = await ctx.joinSession();
  const read = await ctx.callTool(ctx.claim, 'coding.read', { task: taskID });

  expect(read.outcome).toMatchObject({ status: 'ok', result: { state: 'running' } });
});

test('#coding.start spawns a session on the gateway under the action key, and binds it', async () => {
  const base = setupTest();

  const ctx = await base.startATCGateway();

  await ctx.startTask(ctx.claim, {
    name: 'Fix the flaky login test',
    brief: 'Find why the login test fails.',
    repo: { url: 'https://github.com/example/shop.git', ref: 'main' },
  });

  await ctx.runActions();
  await ctx.runSteps();

  const [action] = await readTestActions(ctx.log.writer);

  const spawn = ctx.gateway.calls.find((call) => call.procedure === 'session.spawn');

  expect(spawn?.args['idempotencyKey']).toBe(action?.actionID);
});

test('#coding.read gives a result that matches its output schema, for a session with a pending question, a long reply, a prompt and a tail', async () => {
  const base = setupTest();

  const ctx = await base.startATCGateway();

  ctx.gateway.addSession({
    id: 'cloud.3f9a1c2e.7c1d0e55',
    name: 'billing refactor',
    state: 'blocked',
    pending: 'Which branch should I rebase on?',
    result: 'c'.repeat(3000),
    prompt: 'Refactor the billing module.',
    rows: [
      { role: 'user', text: 'Refactor the billing module.' },
      { role: 'assistant', text: 'Reading.', tools: [{ name: 'Read', input: 'billing.ts' }] },
      { role: 'user', text: 'Go on.' },
      { role: 'assistant', text: 'Which branch?' },
    ],
  });

  const taskID = await ctx.joinSession();

  const read = await ctx.callTool(ctx.claim, 'coding.read', {
    task: taskID,
    prompt: true,
    tail: 2,
  });

  const output = ctx.tools.get('coding.read')?.output;

  invariant(output);
  invariant(read.outcome.status === 'ok');

  expect(buildSchemaParser(output)(read.outcome.result)).toStrictEqual({ isValid: true });

  expect(read.outcome.result).toStrictEqual({
    state: 'waiting',
    question: 'Which branch should I rebase on?',
    lastReply: { text: expect.stringMatching(/^c+$/u), cut: true },
    prompt: { text: 'Refactor the billing module.', cut: false },
    tail: {
      turns: [
        {
          user: 'Refactor the billing module.',
          assistant: 'Reading.',
          tools: ['Read: billing.ts'],
        },
        { user: 'Go on.', assistant: 'Which branch?', tools: [] },
      ],
      cut: false,
    },
  });
});

test('#coding.read gives a result that matches its output schema, for a multi-line reply, tool-use turns and a tail that needs a cut', async () => {
  const base = setupTest();

  const ctx = await base.startATCGateway();

  const reply = [
    'I moved the invoice rounding into `roundInvoice` and updated the callers.',
    '',
    '```ts',
    'export function roundInvoice(cents: number): number {',
    '  return Math.round(cents / 5) * 5;',
    '}',
    '```',
    '',
    'The suite passes: 212 tests, 0 failures. Café totals now round the same way.',
  ].join('\n');

  const longExplanation = `${'The refund path still rounds per line. '.repeat(260)}Done.`;

  ctx.gateway.addSession({
    id: 'cloud.3f9a1c2e.7c1d0e55',
    name: 'invoice rounding',
    state: 'done',
    result: reply,
    prompt: 'Round invoice totals to 5 cents.\n\nKeep the refund path as it is.',
    rows: [
      { role: 'user', text: 'Round invoice totals to 5 cents.\n\nKeep the refund path as it is.' },
      {
        role: 'assistant',
        text: 'Reading the billing module first.',
        tools: [
          { name: 'Read', input: 'src/billing/invoice.ts' },
          { name: 'Bash', input: 'bun test src/billing\n--bail' },
        ],
      },
      { role: 'user', text: 'Why is the refund path different?' },
      { role: 'assistant', text: longExplanation, tools: [{ name: 'Grep', input: 'refund' }] },
      { role: 'user', text: 'Run the suite once more.' },
      {
        role: 'assistant',
        text: reply,
        tools: [{ name: 'Edit', input: 'src/billing/invoice.ts' }],
      },
    ],
  });

  const taskID = await ctx.joinSession();

  const read = await ctx.callTool(ctx.claim, 'coding.read', {
    task: taskID,
    prompt: true,
    tail: 3,
  });

  const output = ctx.tools.get('coding.read')?.output;

  invariant(output);
  invariant(read.outcome.status === 'ok');

  expect(buildSchemaParser(output)(read.outcome.result)).toStrictEqual({ isValid: true });

  expect(read.outcome.result).toMatchObject({
    state: 'idle',
    question: null,
    lastReply: { text: reply, cut: false },
    prompt: {
      text: 'Round invoice totals to 5 cents.\n\nKeep the refund path as it is.',
      cut: false,
    },
    tail: { cut: true },
  });
});

test('#coding.read reads a session with no tail argument', async () => {
  const base = setupTest();

  const ctx = await base.startATCGateway();

  ctx.gateway.addSession({
    id: 'cloud.3f9a1c2e.7c1d0e55',
    state: 'blocked',
    pending: 'Which branch?',
  });

  const taskID = await ctx.joinSession();
  const read = await ctx.callTool(ctx.claim, 'coding.read', { task: taskID });

  const output = ctx.tools.get('coding.read')?.output;

  invariant(output);
  invariant(read.outcome.status === 'ok');

  expect(buildSchemaParser(output)(read.outcome.result)).toStrictEqual({ isValid: true });
});

test('#coding.steer types the text through the gateway as one input', async () => {
  const base = setupTest();

  const ctx = await base.startATCGateway();

  ctx.gateway.addSession({ id: 'cloud.3f9a1c2e.7c1d0e55' });

  const taskID = await ctx.joinSession();

  await ctx.callTool(ctx.claim, 'coding.steer', { task: taskID, text: 'Find why it expires.' });
  await ctx.runActions();

  const typed = ctx.gateway.calls.filter((call) => call.procedure === 'session.submit');

  expect(typed.map((call) => call.args['text'])).toStrictEqual(['Find why it expires.']);
});

test('#coding.message sends the note through the gateway under the action key', async () => {
  const base = setupTest();

  const ctx = await base.startATCGateway();

  ctx.gateway.addSession({ id: 'cloud.3f9a1c2e.7c1d0e55' });

  const taskID = await ctx.joinSession();

  await ctx.callTool(ctx.claim, 'coding.message', {
    task: taskID,
    text: 'Use the shared fixture.',
  });

  await ctx.runActions();

  const [action] = await readTestActions(ctx.log.writer);

  const sent = ctx.gateway.calls.filter((call) => call.procedure === 'session.message');

  expect(sent.map((call) => [call.args['text'], call.args['idempotencyKey']])).toStrictEqual([
    ['Use the shared fixture.', action?.actionID],
  ]);
});

test('#coding.watch writes the wake set of a task that joined a session on the gateway', async () => {
  const base = setupTest();

  const ctx = await base.startATCGateway();

  ctx.gateway.addSession({ id: 'cloud.3f9a1c2e.7c1d0e55' });

  const taskID = await ctx.joinSession();

  const watched = await ctx.callTool(ctx.claim, 'coding.watch', {
    task: taskID,
    wake: ['progress'],
  });

  expect(watched.outcome).toStrictEqual({ status: 'ok', result: { wake: ['progress'] } });
});

test('#coding.stop kills the session on the gateway when the task stops', async () => {
  const base = setupTest();

  const ctx = await base.startATCGateway();

  const taskID = await ctx.startTask(ctx.claim, {
    name: 'Fix the flaky login test',
    brief: 'Find why the login test fails.',
    repo: { url: 'https://github.com/example/shop.git', ref: 'main' },
  });

  await ctx.runActions();
  await ctx.runSteps();

  await writeTaskControl(ctx.context, { taskID, control: 'stop' });

  await ctx.runSteps();
  await ctx.runActions();

  const killed = ctx.gateway.calls.filter((call) => call.procedure === 'session.kill');

  expect(killed).toHaveLength(1);
});
