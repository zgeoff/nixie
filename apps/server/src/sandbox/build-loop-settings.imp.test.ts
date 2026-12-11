import { expect, onTestFinished, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { buildHostHeldName } from '@heynixie/credentials';
import { buildImpPort } from '@heynixie/sandbox-imp';
import { waitForCondition } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectLoopFacts } from '../test-utils/collect-loop-facts';
import { collectRecordsHolding } from '../test-utils/collect-records-holding';
import { startSpawnedNixie } from '../test-utils/start-spawned-nixie';
import type { MatchRecord, TestRecord } from '../test-utils/types';

// These tests need a real impd on a host with /dev/kvm, a sandbox manifest whose loop and
// conversation images impd holds or can pull, and a relay imp that sends the broker's model requests
// to this machine: docs/runbooks/imp-isolation-tests.md names the variables that turn them on.
const hasImpHost =
  (process.env['NIXIE_IMP_TEST_URL'] ?? '') !== '' &&
  (process.env['NIXIE_IMP_TEST_TOKEN'] ?? '') !== '' &&
  (process.env['NIXIE_IMP_TEST_LOOP_MANIFEST'] ?? '') !== '' &&
  (process.env['NIXIE_IMP_TEST_LOOP_RELAY'] ?? '') !== '' &&
  (process.env['NIXIE_IMP_TEST_LOOP_MODEL_PORT'] ?? '') !== '';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const url = process.env['NIXIE_IMP_TEST_URL'] ?? '';
  const token = process.env['NIXIE_IMP_TEST_TOKEN'] ?? '';
  const port = buildImpPort({ url, token });

  const manifestText = await readFile(process.env['NIXIE_IMP_TEST_LOOP_MANIFEST'] ?? '', 'utf8');

  const manifest = z.record(z.string(), z.string()).parse(JSON.parse(manifestText));

  // The broker answers only a host name, and an imp resolves only a granted one, so the model host
  // is a name of its own that the secret's upstream sends to the relay.
  const modelHost = `models-${crypto.randomUUID().slice(0, 8)}.example.com`;
  const secretValue = `nixie-test-${crypto.randomUUID()}`;

  // Each profile names a credential that the secrets file lacks, so nixie grants the secret that
  // impd holds under the profile's own name, and adds none of its own: the loop profile, and the
  // Agent SDK profile of the roles that the loop harness does not serve.
  for (const profileID of ['scripted', 'scripted-direct']) {
    const secretName = buildHostHeldName({ profileID, header: 'x-api-key', host: modelHost });

    await port.addSecret({
      name: secretName,
      value: secretValue,
      host: modelHost,
      header: 'x-api-key',
      scheme: 'raw',
      upstream: process.env['NIXIE_IMP_TEST_LOOP_RELAY'] ?? '',
    });

    stack.defer(() => port.removeSecret(secretName));
  }

  const nixie = await startSpawnedNixie({
    impd: { url, token, manifest },
    modelCredential: 'sandbox-backend',
    isComputerOff: true,
    isCodeOff: true,
    isGoogleOff: true,
    isDevicesOff: true,
    isMcpOff: true,
    isVoiceOff: true,
    routeModel: (upstreamURL) => {
      const answerRequest = (request: Request): Promise<Response> => {
        const target = new URL(request.url);

        return fetch(`${upstreamURL}${target.pathname}${target.search}`, {
          method: request.method,
          headers: request.headers,
          body: request.body,
        });
      };

      const relayed = Bun.serve({
        hostname: '127.0.0.1',
        port: Number(process.env['NIXIE_IMP_TEST_LOOP_MODEL_PORT']),
        fetch: answerRequest,
      });

      stack.defer(() => relayed.stop(true));

      return Promise.resolve({ baseURL: `https://${modelHost}`, config: [] });
    },
  });

  // Kills the loop guest's process in each imp that nixie created, and leaves the imp running. The
  // loop image has no pkill, and the bracket keeps the pattern from matching the script itself.
  const killGuestScript = [
    'for dir in /proc/[0-9]*; do',
    String.raw`  if tr '\0' ' ' < "$dir/cmdline" 2>/dev/null | grep -q 'loop/mai[n][.]js'; then`,
    '    kill -KILL "$(basename "$dir")"',
    '  fi',
    'done',
  ].join('\n');

  const killGuests = async (): Promise<void> => {
    const records = await nixie.readRecords();

    const imps = records.flatMap((record) =>
      record.kind === 'sandbox.created' && typeof record.payload['sandboxID'] === 'string'
        ? [record.payload['sandboxID']]
        : [],
    );

    await Promise.all(
      imps.map(async (imp) => {
        const exec = await port.openExec(imp, ['sh', '-c', killGuestScript], {
          env: {},
          killGraceMs: 1000,
          requireBroker: false,
        });

        await exec.exit;
      }),
    );
  };

  // Each sandbox here is a VM that impd boots, and each request starts a guest in it, so a turn
  // outlasts the spawned harness's own wait.
  const waitForRecord = async (matches: MatchRecord): Promise<TestRecord> => {
    const found: { record: TestRecord | null } = { record: null };

    await waitForCondition(
      async () => {
        const records = await nixie.readRecords();

        found.record = records.find((record) => matches(record)) ?? null;

        return found.record !== null;
      },
      { timeoutMs: 40_000 },
    );

    invariant(found.record !== null, 'the wait ends only on a matching record');

    return found.record;
  };

  return { nixie, secretValue, killGuests, waitForRecord };
}

test.skipIf(!hasImpHost)(
  'it runs a conversation turn with a tool call on the loop profile in an imp, through the broker',
  async () => {
    const ctx = await setupTest();

    const server = ctx.nixie.harness.start();

    await server.ready;

    ctx.nixie.model.addReplies(
      { toolUse: { name: 'time.now', input: {} } },
      { text: 'It is a fine morning for the beds.' },
    );

    await server.request('sendMessage', { thread: 'conversation', text: 'What time is it?' });

    await ctx.waitForRecord(
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    await server.sendStopSignal();

    const exited = await server.waitForExit();

    const records = exited.records;
    const conversation = records.filter((record) => record.thread === 'conversation');

    const usage = {
      uncachedInputTokens: 10,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 5,
    };

    expect({
      kinds: conversation
        .map((record) => record.kind)
        .filter((kind) => kind.startsWith('model.') || kind.startsWith('tool_')),
      usage: conversation
        .filter((record) => record.kind === 'model.message')
        .map((record) => record.payload['usage']),
      replies: conversation
        .filter((record) => record.kind === 'model.reply')
        .map((record) => record.payload['isKept']),
      facts: collectLoopFacts(conversation, []),
      keys: ctx.nixie.model.requests.map((request) => request.headers['x-api-key']),
      paths: ctx.nixie.model.requests.map((request) => request.path),
      keyHolders: collectRecordsHolding(records, ctx.secretValue),
      replyHolders: collectRecordsHolding(records, 'It is a fine morning for the beds.'),
    }).toStrictEqual({
      kinds: [
        'model.transcript_opened',
        'model.input_added',
        'model.request_started',
        'model.message',
        'tool_called',
        'tool_result',
        'model.input_added',
        'model.request_started',
        'model.message',
        'model.reply',
        'model.turn_ended',
      ],
      usage: [usage, usage],
      replies: [true],
      facts: {
        calls: [
          {
            callKey: expect.any(String),
            tool: 'time.now',
            outcomes: ['result'],
            inputs: 1,
            actions: [null],
          },
        ],
        strayResults: 0,
        strayInputs: 0,
        missingActions: 0,
        requests: 2,
        repeatedRequests: 0,
        messages: 2,
        requestEnds: [],
        turnEnds: ['finished'],
        keptReplies: 1,
        voidedKeptReplies: 0,
      },
      keys: [ctx.secretValue, ctx.secretValue],
      paths: ['/v1/messages', '/v1/messages'],
      keyHolders: [],
      replyHolders: expect.arrayContaining(['model.reply']),
    });
  },
);

test.skipIf(!hasImpHost)(
  'it runs a started task on the loop profile in an imp, through the broker, to its end',
  async () => {
    const ctx = await setupTest();

    const server = ctx.nixie.harness.start();

    await server.ready;

    // A started task's prompt names the task, and the conversation's names none.
    ctx.nixie.model.addReplies(
      {
        toolUse: {
          name: 'task.start',
          input: { name: 'Seed order', brief: 'Draft the seed order for the spring beds.' },
        },
        when: (body) => !JSON.stringify(body.system ?? '').includes('a task working for'),
      },
      {
        text: 'Passed to the Seed order task.',
        when: (body) => !JSON.stringify(body.system ?? '').includes('a task working for'),
      },
      {
        toolUse: { name: 'task.report', input: { summary: 'The seed order is drafted.' } },
        when: (body) => JSON.stringify(body.system ?? '').includes('a task working for'),
      },
      {
        text: 'Reported.',
        when: (body) => JSON.stringify(body.system ?? '').includes('a task working for'),
      },
      {
        text: 'The seed order is drafted.',
        when: (body) => !JSON.stringify(body.system ?? '').includes('a task working for'),
      },
    );

    await server.request('sendMessage', { thread: 'conversation', text: 'Draft the seed order.' });

    const closed = await ctx.waitForRecord((record) => record.kind === 'task.closed');

    await ctx.waitForRecord(
      (record) =>
        record.kind === 'model.turn_ended' &&
        record.thread === 'conversation' &&
        record.sequence > closed.sequence,
    );

    await server.sendStopSignal();

    const exited = await server.waitForExit();

    const records = exited.records;
    const task = records.filter((record) => record.thread === closed.thread);

    const usage = {
      uncachedInputTokens: 10,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 5,
    };

    expect({
      ends: task
        .filter((record) => record.kind === 'task.run_ended')
        .map((record) => record.payload['cause']),
      usage: task
        .filter((record) => record.kind === 'model.message')
        .map((record) => record.payload['usage']),
      replies: task
        .filter((record) => record.kind === 'model.reply')
        .map((record) => record.payload['isKept']),
      facts: collectLoopFacts(task, []),
      reports: records
        .filter((record) => record.kind === 'task_message' && record.thread === 'conversation')
        .map((record) => record.payload['kind']),
      keys: ctx.nixie.model.requests.map((request) => request.headers['x-api-key']),
      keyHolders: collectRecordsHolding(records, ctx.secretValue),
      replyHolders: collectRecordsHolding(records, 'The seed order is drafted.'),
    }).toStrictEqual({
      ends: ['reported'],
      usage: [usage, usage],
      replies: [true],
      facts: {
        calls: [
          {
            callKey: expect.any(String),
            tool: 'task.report',
            outcomes: ['result'],
            inputs: 1,
            actions: [null],
          },
        ],
        strayResults: 0,
        strayInputs: 0,
        missingActions: 0,
        requests: 2,
        repeatedRequests: 0,
        messages: 2,
        requestEnds: [],
        turnEnds: ['finished'],
        keptReplies: 1,
        voidedKeptReplies: 0,
      },
      reports: ['report'],
      keys: Array.from({ length: 5 }, () => ctx.secretValue),
      keyHolders: [],
      replyHolders: expect.arrayContaining(['model.reply']),
    });
  },
);

test.skipIf(!hasImpHost)(
  'it ends the request of a guest killed in its imp after a tool call as failed, and the next step answers without running the call again',
  async () => {
    const ctx = await setupTest();

    const server = ctx.nixie.harness.start();

    await server.ready;

    const held = Promise.withResolvers<void>();

    ctx.nixie.model.addReplies(
      { toolUse: { name: 'time.now', input: {} } },
      { text: 'It is a fine morning for the beds.', gate: held.promise },
      { text: 'It is a fine morning for the beds.' },
    );

    await server.request('sendMessage', { thread: 'conversation', text: 'What time is it?' });

    await ctx.waitForRecord(
      (record) =>
        record.kind === 'tool_result' &&
        record.thread === 'conversation' &&
        record.payload['outcome'] === 'result',
    );

    await waitForCondition(
      async () => {
        const current = await ctx.nixie.readRecords();

        const started = current.filter(
          (record) => record.kind === 'model.request_started' && record.thread === 'conversation',
        );

        return started.length === 2 && ctx.nixie.model.requests.length === 2;
      },
      { timeoutMs: 40_000 },
    );

    await ctx.killGuests();

    held.resolve();

    await ctx.nixie.advanceUntilRecord(
      10_000,
      4,
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    await server.sendStopSignal();

    const exited = await server.waitForExit();

    const records = exited.records;
    const conversation = records.filter((record) => record.thread === 'conversation');
    const [, second, third] = ctx.nixie.model.requests;

    expect({
      errors: conversation
        .filter((record) => record.kind === 'task.step_errored')
        .map((record) => record.payload['reason']),
      replies: conversation
        .filter((record) => record.kind === 'model.reply')
        .map((record) => record.payload['isKept']),
      calls: conversation.filter((record) => record.kind === 'tool_called').length,
      facts: collectLoopFacts(conversation, []),
      isResent: JSON.stringify(second?.body) === JSON.stringify(third?.body),
      keys: ctx.nixie.model.requests.map((request) => request.headers['x-api-key']),
      keyHolders: collectRecordsHolding(records, ctx.secretValue),
      replyHolders: collectRecordsHolding(records, 'It is a fine morning for the beds.'),
    }).toStrictEqual({
      errors: ['guest'],
      replies: [true],
      calls: 1,
      facts: {
        calls: [
          {
            callKey: expect.any(String),
            tool: 'time.now',
            outcomes: ['result'],
            inputs: 1,
            actions: [null],
          },
        ],
        strayResults: 0,
        strayInputs: 0,
        missingActions: 0,
        requests: 3,
        repeatedRequests: 1,
        messages: 2,
        requestEnds: ['failed:guest estimated'],
        turnEnds: ['finished'],
        keptReplies: 1,
        voidedKeptReplies: 0,
      },
      isResent: true,
      keys: [ctx.secretValue, ctx.secretValue, ctx.secretValue],
      keyHolders: [],
      replyHolders: expect.arrayContaining(['model.reply']),
    });
  },
);
