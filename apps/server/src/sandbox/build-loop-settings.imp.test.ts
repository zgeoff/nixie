import { expect, onTestFinished, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { buildLegacyHostHeldName } from '@heynixie/credentials';
import { makeKeyedFetch } from '@heynixie/egress/test-utils';
import {
  bindHarness,
  buildGatewayBaseURL,
  toolFieldsSchema,
  transcriptOpenedFieldsSchema,
} from '@heynixie/models';
import { buildMockLoopProfile } from '@heynixie/models/test-utils';
import type { SandboxAdapter } from '@heynixie/sandbox';
import { buildSandboxSpec, sandboxSizes } from '@heynixie/sandbox';
import { buildImpPort, buildImpSandboxAdapter, parseImpConfig } from '@heynixie/sandbox-imp';
import { setupTestRecorder } from '@heynixie/sandbox/test-utils';
import { buildGuestCommand, startLoopGuest } from '@heynixie/sessions/runner';
import { createSpendGateway } from '@heynixie/spend-model-gateway';
import { waitForCondition } from '@heynixie/testing';
import { buildToolSearchTool, renderDeferredToolBlock } from '@heynixie/tools/search';
import type { FrameInput, LoopGuestFrame, LoopTurnProfile } from '@heynixie/wire/loop';
import { loopGuestFrameSchema } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectLoopFacts } from '../test-utils/collect-loop-facts';
import { collectRecordsHolding } from '../test-utils/collect-records-holding';
import { parseLiveLoopMode } from '../test-utils/parse-live-loop-mode';
import type { TestLogRecord } from '../test-utils/read-test-records';
import { startSpawnedNixie } from '../test-utils/start-spawned-nixie';
import type { MatchRecord, TestRecord } from '../test-utils/types';
import { loadSandboxManifest } from './load-sandbox-manifest';

// These tests need a real impd on a host with /dev/kvm, a sandbox manifest whose loop image impd holds or can pull, and a relay imp that sends the broker's model requests
// to this machine: docs/runbooks/imp-isolation-tests.md names the variables that turn them on.
const hasImpHost =
  (process.env['NIXIE_IMP_TEST_URL'] ?? '') !== '' &&
  (process.env['NIXIE_IMP_TEST_TOKEN'] ?? '') !== '' &&
  (process.env['NIXIE_IMP_TEST_LOOP_MANIFEST'] ?? '') !== '' &&
  (process.env['NIXIE_IMP_TEST_LOOP_RELAY'] ?? '') !== '' &&
  (process.env['NIXIE_IMP_TEST_LOOP_MODEL_PORT'] ?? '') !== '';

// The live rows send real requests that spend from the credential's account, so NIXIE_IMP_LIVE_LOOP
// names the one credential mode whose row runs, and the file refuses to load on a bad value. The
// runbook's "Run the live rows by hand" section names each mode's variables.
const liveMode = parseLiveLoopMode(process.env);

interface GrantedSecret {
  readonly name: string;
  readonly host: string;
}

function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const config = parseImpConfig({
    IMP_URL: process.env['NIXIE_IMP_TEST_URL'],
    IMP_TOKEN: process.env['NIXIE_IMP_TEST_TOKEN'],
    IMP_HOST_ADDRESSES: process.env['NIXIE_IMP_TEST_HOST_ADDRESSES'],
    IMP_EGRESS_DENY: process.env['NIXIE_IMP_TEST_EGRESS_DENY'],
  });

  const port = buildImpPort(config);
  const manifestPath = process.env['NIXIE_IMP_TEST_LOOP_MANIFEST'] ?? '';

  // Boots a test build whose conversation and task roles run on a loop profile on this impd, with
  // tool search off unless the row turns it on.
  const startNixie = async (options: { readonly isLoopToolSearch?: boolean } = {}) => {
    const manifestText = await readFile(manifestPath, 'utf8');

    const manifest = z.record(z.string(), z.string()).parse(JSON.parse(manifestText));

    // The broker answers only a host name, and an imp resolves only a granted one, so the model
    // host is a name of its own that the secret's upstream sends to the relay.
    const modelHost = `models-${crypto.randomUUID().slice(0, 8)}.example.com`;
    const secretValue = `nixie-test-${crypto.randomUUID()}`;

    // Each profile names a credential that the secrets file lacks, so nixie grants the secret that
    // impd holds under the profile's own name, which still works, and adds none of its own for a loop
    // profile.
    for (const profileID of ['scripted', 'scripted-direct']) {
      const secretName = buildLegacyHostHeldName({
        profileID,
        credential: '',
        heldBy: 'profile',
        header: 'x-api-key',
        host: modelHost,
      });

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
      impd: { url: config.url, token: config.token, manifest },
      modelCredential: 'sandbox-backend',
      isComputerOff: true,
      isCodeOff: true,
      isGoogleOff: true,
      isDevicesOff: true,
      isMcpOff: true,
      isVoiceOff: true,
      ...(options.isLoopToolSearch === true ? { isLoopToolSearch: true } : {}),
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

    // Kills the loop guest's process in each imp that nixie created, and leaves the imp running.
    // The loop image has no pkill, and the bracket keeps the pattern from matching the script.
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

    // The key stays in these two, so an assertion sees only a count and the kinds of records.
    const countKeyedRequests = (): number =>
      nixie.model.requests.filter((request) => request.headers['x-api-key'] === secretValue).length;

    const collectKeyHolders = (records: readonly TestLogRecord[]): readonly string[] =>
      collectRecordsHolding(records, secretValue);

    return { nixie, killGuests, waitForRecord, countKeyedRequests, collectKeyHolders };
  };

  // A gateway route takes its ID from the profile's, so a live profile carries the plan route's ID.
  const routeID = process.env['NIXIE_IMP_TEST_CODEX_PLAN_ROUTE'] ?? 'gpt-6-luna';

  const readLiveProfile = () => {
    const mode = parseLiveLoopMode(process.env);

    invariant(mode !== null, 'a live row runs only with NIXIE_IMP_LIVE_LOOP set');

    return buildMockLoopProfile({
      id: routeID,
      api: mode.api,
      baseURL: mode.baseURL,
      model: process.env['NIXIE_IMP_LIVE_LOOP_MODEL'] ?? '',
      planLogin: mode.isPlanLogin,
      effort: 'low',
    });
  };

  // Starts the guest of the loop image in a sandbox whose grant names the secret, as a step does,
  // and gives a function that runs one turn with a tool call on it: a request that offers the tool,
  // then the tool's result.
  const startLiveGuest = async (
    adapter: SandboxAdapter,
    secret: GrantedSecret,
    toTurnProfile: (sandboxID: string, profile: LoopTurnProfile) => Promise<LoopTurnProfile>,
  ) => {
    const images = await loadSandboxManifest(manifestPath);

    const image = images.loop;

    invariant(image !== undefined, 'the sandbox manifest names the loop image');

    const harness = bindHarness(readLiveProfile());

    await adapter.addImage(image);

    const sandbox = await adapter.create(
      buildSandboxSpec({
        kind: 'conversation',
        image: image.name,
        owner: 'loop_live_check',
        limits: sandboxSizes.loop,
        modelGrant: harness.buildGrant({ ...secret, header: harness.secretHeader }),
      }),
    );

    stack.defer(() => sandbox.destroy());

    const guest = await startLoopGuest(sandbox, buildGuestCommand(adapter, harness.guest));

    stack.defer(() => guest.stop());

    const frames = guest.frames[Symbol.asyncIterator]();
    const bound = harness.toTurnProfile('kept');

    const profile = await toTurnProfile(sandbox.id, bound);

    const readAnswer = async (request: number): Promise<LoopGuestFrame> => {
      const next = await frames.next();

      invariant(next.done !== true, `the guest closed before it answered request ${request}`);

      const frame = loopGuestFrameSchema.parse(next.value);

      invariant(frame.request === request, `the guest answered ${frame.request}, not ${request}`);

      return frame;
    };

    const runToolTurn = async () => {
      const input: FrameInput = {
        cacheKey: crypto.randomUUID(),
        system: 'You answer in one short sentence.',
        tools: [
          {
            name: 'read_tide',
            description: 'Reads the time of the next high tide at a harbour.',
            inputSchema: {
              type: 'object',
              properties: { harbour: { type: 'string' } },
              required: ['harbour'],
            },
          },
        ],
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'When is the next high tide at Port Elm? Use the tool.' },
            ],
          },
        ],
      };

      await guest.send({ type: 'request', request: 1, profile, input });

      const first = await readAnswer(1);

      // A failure's detail is the model API's own text, which can echo the credential, so the
      // message names only its fixed code.
      invariant(
        first.type === 'answer',
        () => `the first request failed with ${first.type === 'failed' ? first.error : first.type}`,
      );

      await guest.send({
        type: 'request',
        request: 2,
        profile,
        input: {
          ...input,
          messages: [
            ...input.messages,
            first.message,
            {
              role: 'result',
              call: 0,
              isError: false,
              content: [{ type: 'text', text: 'High tide at Port Elm is at 06:42.' }],
            },
          ],
        },
      });

      const second = await readAnswer(2);

      const answers = [first, second];

      // what a turn with one tool call shows, whatever words the model picks
      return {
        types: answers.map((answer) => answer.type),
        stops: answers.map((answer) => (answer.type === 'answer' ? answer.stop : answer.error)),
        calls: answers.flatMap((answer) =>
          answer.type === 'answer'
            ? answer.message.content.flatMap((block) => (block.type === 'call' ? [block.name] : []))
            : [],
        ),
        isResultStated:
          second.type === 'answer' &&
          second.message.content.some(
            (block) => block.type === 'text' && block.text.includes('06:42'),
          ),
        hasUsage: answers.map((answer) => (answer.usage?.outputTokens ?? 0) > 0),
      };
    };

    // A turn where the tide tool is deferred: the model searches, the result loads the tool, and
    // the model then calls it.
    const runSearchTurn = async () => {
      const input: FrameInput = {
        cacheKey: crypto.randomUUID(),
        system: 'You answer in one short sentence.',
        tools: [
          {
            name: 'mcp__nixie__read_tide',
            description: 'Reads the time of the next high tide at a harbour.',
            inputSchema: {
              type: 'object',
              properties: { harbour: { type: 'string' } },
              required: ['harbour'],
            },
            isDeferred: true,
          },
          {
            name: 'mcp__nixie__tool_search',
            description: buildToolSearchTool().description,
            inputSchema: {
              type: 'object',
              properties: { query: { type: 'string' } },
              required: ['query'],
            },
          },
        ],
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'When is the next high tide at Port Elm? Use a tool.' },
              { type: 'text', text: renderDeferredToolBlock(['mcp__nixie__read_tide']) ?? '' },
            ],
          },
        ],
      };

      await guest.send({ type: 'request', request: 1, profile, input });

      const first = await readAnswer(1);

      invariant(
        first.type === 'answer',
        () => `the first request failed with ${first.type === 'failed' ? first.error : first.type}`,
      );

      await guest.send({
        type: 'request',
        request: 2,
        profile,
        input: {
          ...input,
          messages: [
            ...input.messages,
            first.message,
            {
              role: 'result',
              call: 0,
              isError: false,
              content: [{ type: 'text', text: '{"tools":["mcp__nixie__read_tide"]}' }],
              loads: ['mcp__nixie__read_tide'],
            },
          ],
        },
      });

      const second = await readAnswer(2);

      const answers = [first, second];

      return {
        types: answers.map((answer) => answer.type),
        calls: answers.flatMap((answer) =>
          answer.type === 'answer'
            ? answer.message.content.flatMap((block) => (block.type === 'call' ? [block.name] : []))
            : [],
        ),
      };
    };

    return { runToolTurn, runSearchTurn };
  };

  // The guest of a sandbox whose grant names a secret that impd already holds for the API's host.
  const startHeldSecretGuest = async () => {
    const secretName = process.env['NIXIE_IMP_LIVE_LOOP_SECRET'] ?? '';

    const hosts = await port.readSecretHosts(secretName);

    invariant(hosts?.[0] !== undefined, `impd holds the secret ${secretName} for a host`);

    const recorder = await setupTestRecorder();

    const adapter = buildImpSandboxAdapter({
      port,
      recorder: recorder.recorder,
      config,
      toolTarget: () => ({ path: '/nonexistent/tools.sock' }),
    });

    return startLiveGuest(adapter, { name: secretName, host: hosts[0] }, (_sandboxID, profile) =>
      Promise.resolve(profile),
    );
  };

  // The guest of a sandbox whose requests go through the model gateway's plan route, with the
  // route key as the secret, as a deployment with spendStop set runs one.
  const startPlanGuest = async () => {
    const spend = createSpendGateway({
      url: process.env['NIXIE_IMP_TEST_CODEX_PLAN_CONTROL'] ?? '',
      fetch: makeKeyedFetch(
        'authorization',
        `Bearer ${process.env['NIXIE_IMP_TEST_CODEX_PLAN_CONTROL_TOKEN'] ?? ''}`,
      ),
    });

    const logins = await spend.readPlanLogins();

    invariant(logins.kind === 'ok', 'the gateway answered for its plan logins');

    const login = logins.value[routeID];

    invariant(login?.status === 'active', 'the plan route holds an active login');

    const accountID = login.accountID;
    const planType = login.planType;

    invariant(accountID !== null && planType !== null, 'the login names its account');

    const modelURL = process.env['NIXIE_IMP_TEST_CODEX_PLAN_GATEWAY'] ?? '';
    const secretName = `nixie-test-${crypto.randomUUID().slice(0, 8)}`;

    const host = new URL(readLiveProfile().baseURL).hostname;

    await port.addSecret({
      name: secretName,
      value: process.env['NIXIE_IMP_TEST_CODEX_PLAN_ROUTE_KEY'] ?? '',
      host,
      header: 'authorization',
      scheme: 'bearer',
      upstream: modelURL,
    });

    stack.defer(() => port.removeSecret(secretName));

    const recorder = await setupTestRecorder();

    const adapter = buildImpSandboxAdapter({
      port,
      recorder: recorder.recorder,
      config,
      toolTarget: () => ({ path: '/nonexistent/tools.sock' }),
      modelGateway: { modelURL },
    });

    return startLiveGuest(adapter, { name: secretName, host }, async (sandboxID, profile) => {
      // A registration whose answer is lost can still have taken, so the removal comes first.
      stack.defer(async () => {
        const removed = await spend.removeSandbox(sandboxID);

        invariant(
          removed.kind === 'ok',
          `the gateway refused to remove sandbox ${sandboxID}; remove its registration by hand`,
        );
      });

      const registered = await spend.putSandbox(sandboxID, null);

      invariant(registered.kind === 'ok', 'the gateway took the sandbox');

      return {
        ...profile,
        baseURL: buildGatewayBaseURL(profile.baseURL, {
          sandboxName: sandboxID,
          profileID: routeID,
        }),
        credential: { kind: 'chatgpt_plan', accountID, planType },
      };
    });
  };

  return { startNixie, startHeldSecretGuest, startPlanGuest };
}

test.skipIf(!hasImpHost)(
  'it runs a conversation turn with a tool call on the loop profile in an imp, through the broker',
  async () => {
    const ctx = setupTest();

    const booted = await ctx.startNixie();

    const server = booted.nixie.harness.start();

    await server.ready;

    booted.nixie.model.addReplies(
      { toolUse: { name: 'time.now', input: {} } },
      { text: 'It is a fine morning for the beds.' },
    );

    await server.request('sendMessage', { thread: 'conversation', text: 'What time is it?' });

    await booted.waitForRecord(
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
        .map((record) => typeof record.payload['messageID'] === 'string'),
      facts: collectLoopFacts(conversation, []),
      keyedRequests: booted.countKeyedRequests(),
      paths: booted.nixie.model.requests.map((request) => request.path),
      keyHolders: booted.collectKeyHolders(records),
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
      keyedRequests: 2,
      paths: ['/v1/messages', '/v1/messages'],
      keyHolders: [],
      replyHolders: expect.arrayContaining(['model.reply']),
    });
  },
);

test.skipIf(!hasImpHost)(
  'it runs a search and then a call of the tool it loaded on the loop profile in an imp, through the broker',
  async () => {
    const ctx = setupTest();

    const booted = await ctx.startNixie({ isLoopToolSearch: true });

    const server = booted.nixie.harness.start();

    await server.ready;

    booted.nixie.model.addReplies(
      { toolUse: { name: 'mcp__nixie__tool_search', input: { query: 'place list', limit: 1 } } },
      { toolUse: { name: 'mcp__nixie__place_list', input: {} } },
      { text: 'nixie holds no places yet.' },
    );

    await server.request('sendMessage', {
      thread: 'conversation',
      text: 'Which places do you trust?',
    });

    await booted.waitForRecord(
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    await server.sendStopSignal();

    const exited = await server.waitForExit();

    const conversation = exited.records.filter((record) => record.thread === 'conversation');
    const facts = collectLoopFacts(conversation, []);

    // the host's own writes: the opening's deferred flag and the search result's loads
    const readable = conversation.flatMap((record) =>
      record.erasable.status === 'readable' ? [{ kind: record.kind, ...record.erasable }] : [],
    );

    const openingTools = readable
      .filter((record) => record.kind === 'model.transcript_opened')
      .flatMap((record) => transcriptOpenedFieldsSchema.parse(record.fields).tools);

    const loads = readable
      .filter((record) => record.kind === 'model.input_added')
      .flatMap((record) => toolFieldsSchema.safeParse(record.fields).data?.messages[0].loads ?? []);

    expect({
      calls: facts.calls.map((call) => [call.tool, call.outcomes]),
      isPlaceListDeferred: openingTools.some(
        (tool) => tool.name === 'mcp__nixie__place_list' && tool.isDeferred === true,
      ),
      loads,
      turnEnds: facts.turnEnds,
      keyedRequests: booted.countKeyedRequests(),
      keyHolders: booted.collectKeyHolders(exited.records),
    }).toStrictEqual({
      calls: [
        ['tool.search', ['result']],
        ['place.list', ['result']],
      ],
      isPlaceListDeferred: true,
      loads: ['mcp__nixie__place_list'],
      turnEnds: ['finished'],
      keyedRequests: 3,
      keyHolders: [],
    });
  },
);

test.skipIf(!hasImpHost)(
  'it runs a started task on the loop profile in an imp, through the broker, to its end',
  async () => {
    const ctx = setupTest();

    const booted = await ctx.startNixie();

    const server = booted.nixie.harness.start();

    await server.ready;

    // A started task's prompt names the task, and the conversation's names none.
    booted.nixie.model.addReplies(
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

    const closed = await booted.waitForRecord((record) => record.kind === 'task.closed');

    await booted.waitForRecord(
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
        .map((record) => typeof record.payload['messageID'] === 'string'),
      facts: collectLoopFacts(task, []),
      reports: records
        .filter((record) => record.kind === 'task_message' && record.thread === 'conversation')
        .map((record) => record.payload['kind']),
      keyedRequests: booted.countKeyedRequests(),
      keyHolders: booted.collectKeyHolders(records),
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
      keyedRequests: 5,
      keyHolders: [],
      replyHolders: expect.arrayContaining(['model.reply']),
    });
  },
);

test.skipIf(!hasImpHost)(
  'it ends the request of a guest killed in its imp after a tool call as failed, and the next step answers without running the call again',
  async () => {
    const ctx = setupTest();

    const booted = await ctx.startNixie();

    const server = booted.nixie.harness.start();

    await server.ready;

    const held = Promise.withResolvers<void>();

    booted.nixie.model.addReplies(
      { toolUse: { name: 'time.now', input: {} } },
      { text: 'It is a fine morning for the beds.', gate: held.promise },
      { text: 'It is a fine morning for the beds.' },
    );

    await server.request('sendMessage', { thread: 'conversation', text: 'What time is it?' });

    await booted.waitForRecord(
      (record) =>
        record.kind === 'tool_result' &&
        record.thread === 'conversation' &&
        record.payload['outcome'] === 'result',
    );

    await waitForCondition(
      async () => {
        const current = await booted.nixie.readRecords();

        const started = current.filter(
          (record) => record.kind === 'model.request_started' && record.thread === 'conversation',
        );

        return started.length === 2 && booted.nixie.model.requests.length === 2;
      },
      { timeoutMs: 40_000 },
    );

    await booted.killGuests();

    held.resolve();

    await booted.nixie.advanceUntilRecord(
      10_000,
      4,
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    await server.sendStopSignal();

    const exited = await server.waitForExit();

    const records = exited.records;
    const conversation = records.filter((record) => record.thread === 'conversation');
    const [, second, third] = booted.nixie.model.requests;

    expect({
      errors: conversation
        .filter((record) => record.kind === 'task.step_errored')
        .map((record) => record.payload['reason']),
      replies: conversation
        .filter((record) => record.kind === 'model.reply')
        .map((record) => typeof record.payload['messageID'] === 'string'),
      calls: conversation.filter((record) => record.kind === 'tool_called').length,
      facts: collectLoopFacts(conversation, []),
      isResent: JSON.stringify(second?.body) === JSON.stringify(third?.body),
      keyedRequests: booted.countKeyedRequests(),
      keyHolders: booted.collectKeyHolders(records),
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
        requestEnds: ['failed:guest uncounted'],
        turnEnds: ['finished'],
        keptReplies: 1,
        voidedKeptReplies: 0,
      },
      isResent: true,
      keyedRequests: 3,
      keyHolders: [],
      replyHolders: expect.arrayContaining(['model.reply']),
    });
  },
);

test.skipIf(liveMode?.row !== 'held-secret')(
  'it runs a live turn with a tool call on the loop guest in an imp, with a credential that impd holds and its broker adds',
  async () => {
    const ctx = setupTest();

    const guest = await ctx.startHeldSecretGuest();
    const turn = await guest.runToolTurn();

    expect(turn).toStrictEqual({
      types: ['answer', 'answer'],
      stops: ['calls', 'end'],
      calls: ['read_tide'],
      isResultStated: true,
      hasUsage: [true, true],
    });
  },
);

test.skipIf(liveMode?.row !== 'plan-route')(
  "it runs a live turn with a tool call on the loop guest in an imp, on a ChatGPT plan through the model gateway's plan route",
  async () => {
    const ctx = setupTest();

    const guest = await ctx.startPlanGuest();
    const turn = await guest.runToolTurn();

    expect(turn).toStrictEqual({
      types: ['answer', 'answer'],
      stops: ['calls', 'end'],
      calls: ['read_tide'],
      isResultStated: true,
      hasUsage: [true, true],
    });
  },
);

test.skipIf(liveMode?.row !== 'held-secret')(
  'it runs a live turn on the loop guest in an imp where the model searches for a deferred tool, then calls the tool the result loaded',
  async () => {
    const ctx = setupTest();

    const guest = await ctx.startHeldSecretGuest();
    const turn = await guest.runSearchTurn();

    expect(turn).toStrictEqual({
      types: ['answer', 'answer'],
      calls: ['mcp__nixie__tool_search', 'mcp__nixie__read_tide'],
    });
  },
);
