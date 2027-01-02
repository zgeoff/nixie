import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { field } from '@heynixie/kernel';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock, toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { readNixieSettings } from '../config/read-nixie-settings.ts';
import { buildScriptedEncoder } from '../search/test-utils/build-scripted-encoder.ts';
import { buildScriptedModels } from '../test-utils/build-scripted-models.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';
import { readAgentID } from '../test-utils/read-agent-id.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { buildListedNixie } from './build-listed-nixie.ts';
import type { NixieCapabilities } from './build-nixie-capabilities.ts';
import { buildNixie } from './build-nixie.ts';
import { installNixieHost } from './install-nixie-host.ts';
import { openPublicNetwork } from './open-nixie-host.ts';
import { pickNixieSettings } from './pick-nixie-settings.ts';
import { startNixieHost, startWiredHost } from './start-nixie-host.ts';
import { systemIDs } from './system-ids.ts';
import { signInDevice } from './test-utils/sign-in-device.ts';
import { startInlineNixie } from './test-utils/start-inline-nixie.ts';
import { startTestNixie } from './test-utils/start-test-nixie.ts';
import type { AddToNixie } from './test-utils/types.ts';
import type { NixieParts } from './types.ts';

function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const folder = mkdtempSync(join(tmpdir(), 'nixie-host-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const writeKey = (name: string) => {
    const path = join(folder, name);

    writeFileSync(path, crypto.getRandomValues(new Uint8Array(32)));

    return path;
  };

  const config = {
    dataPath: join(folder, 'nixie.db'),
    rootKeyPath: writeKey('root.key'),
    homeZone: 'UTC',
  };

  const scripted = buildScriptedEncoder();

  const deps = {
    clock: systemClock,
    ids: systemIDs,
    encoder: scripted.encoder,
    log: throwHookFailure,
  };

  const start = async (rootKeyPath = config.rootKeyPath) => {
    const started = await startNixieHost({ ...config, rootKeyPath }, deps);

    if (started.kind === 'started') {
      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });
    }

    return started;
  };

  // Starts with a scripted model, and notes the effort of each request.
  const startWithModel = async (
    provider: ReturnType<typeof buildScriptedProvider>['provider'],
    efforts: string[],
  ) => {
    const started = await startInlineNixie(config, {
      ...deps,
      model: {
        ...buildScriptedModels(),
        harness: (profile) => ({
          stream: (request, signal) => {
            efforts.push(profile.effort);

            return provider.stream(request, signal);
          },
        }),
      },
    });

    invariant(started.kind === 'started', 'the installed store did not start');

    stack.defer(async () => {
      await started.nixie.stop({ graceMs: 0 });
    });

    return started.nixie;
  };

  const startInstalled = async () => {
    await writeInstalledStore(folder);

    const started = await start();

    invariant(started.kind === 'started', 'the installed store did not start');

    return started.nixie;
  };

  return {
    config,
    encoderSessions: scripted.sessionEvents,
    writeKey,
    install: () => installNixieHost(config, deps),
    start,
    startAdding: (add: AddToNixie) => startTestNixie({ config, deps, add }),
    startInstalled,
    startWithModel,

    // Starts on a store installed with this root key, and keeps each line that nixie's own log writes.
    startLogging: async (rootKey: Uint8Array) => {
      await writeInstalledStore(folder, undefined, rootKey);

      const lines: Record<string, unknown>[] = [];

      const started = await startInlineNixie(config, {
        ...deps,
        log: (event, fields) => {
          lines.push({ event, ...fields });

          throwHookFailure(event, fields);
        },
      });

      invariant(started.kind === 'started', 'the installed store did not start');

      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });

      return { log: started.nixie.log, lines };
    },

    // Starts on an installed store with one feature left out of the distribution.
    startLeavingOut: async (name: string) => {
      await writeInstalledStore(folder);

      const started = await startWiredHost(config, deps, {
        openNetwork: openPublicNetwork,
        buildNixie: (actors, parts) => {
          const nixie = buildNixie(actors, parts);
          const table = nixie.capabilities;
          const own = `${name}.`;

          const capabilities: NixieCapabilities = {
            ...table,
            rows: table.rows.filter((row) => !row.startsWith(own)),
            for: (caller) => table.for(caller).filter((operation) => !operation.startsWith(own)),
            forKind: (kind) =>
              table.forKind(kind).filter((operation) => !operation.startsWith(own)),
          };

          const features = nixie.plan.features.filter((feature) => feature.name !== name);

          invariant(
            features.length === nixie.plan.features.length - 1,
            `the plan includes ${name}`,
          );

          const plan = Object.assign(nixie.plan, { features, capabilities });

          return { ...nixie, plan, capabilities };
        },
      });

      if (started.kind === 'started') {
        stack.defer(async () => {
          await started.nixie.stop({ graceMs: 0 });
        });
      }

      return started;
    },

    // Starts an installed store from the environment, and returns what the distribution is built with.
    startReadingParts: async (env: Readonly<Record<string, string>>) => {
      await writeInstalledStore(folder);

      const picked = pickNixieSettings(
        readNixieSettings({
          NIXIE_DATA_PATH: config.dataPath,
          NIXIE_ROOT_KEY_PATH: config.rootKeyPath,
          ...env,
        }).settings,
        'start',
      );

      invariant(picked.kind === 'picked', 'the settings are complete');

      const built: NixieParts[] = [];

      const started = await startInlineNixie(picked.settings, deps, {
        buildNixie: (actors, parts) => {
          built.push(parts);

          return buildNixie(actors, parts);
        },
      });

      invariant(started.kind === 'started', 'the installed store did not start');

      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });

      return built;
    },

    // Starts on a conversation that fails to open, which is the last step of a start.
    startFailingLast: () =>
      startWiredHost(config, deps, {
        openNetwork: openPublicNetwork,
        buildNixie: (actors, parts) => {
          const nixie = buildNixie(actors, parts);

          return {
            ...nixie,
            built: {
              ...nixie.built,
              assistant: {
                ...nixie.built.assistant,
                openConversation: () => Promise.reject(new Error('the conversation is damaged')),
              },
            },
          };
        },
      }),
  };
}

test('it refuses to start when nothing was installed at the data path', async () => {
  const ctx = setupTest();

  const result = await ctx.start();

  expect(result).toStrictEqual({
    kind: 'refused',
    reason: 'not-installed',
    detail: `no store at ${ctx.config.dataPath}; run the install first`,
  });
});

test('it refuses to start with no root key at the path, before it opens the store', async () => {
  const ctx = setupTest();

  await ctx.install();

  const result = await ctx.start(join(ctx.config.dataPath, '..', 'absent.key'));

  expect(result).toMatchObject({
    kind: 'refused',
    reason: 'missing-root',
  });
});

test('it refuses a root key the store was not installed with', async () => {
  const ctx = setupTest();

  await ctx.install();

  const result = await ctx.start(ctx.writeKey('other.key'));

  expect(result).toMatchObject({
    kind: 'refused',
    reason: 'key',
  });
});

test('it scrubs its root key from its own log in each form that a text writes it, and leaves ordinary words alone', async () => {
  const ctx = setupTest();

  // It has a plus and a slash in base64, which base64url writes another way.
  const key = String.raw`>>>???thistle "Barrow"\7731 fenn`;
  const bytes = Buffer.from(key);

  const logged = await ctx.startLogging(bytes);

  logged.log('shed.said', {
    hex: bytes.toString('hex'),
    base64: bytes.toString('base64'),
    unpadded: bytes.toString('base64').replace(/=$/u, ''),
    base64url: bytes.toString('base64url'),
    text: `the key is ${key}`,
    json: JSON.stringify({ key }),
    url: `https://shed.test/?key=${encodeURIComponent(key)}`,
    words: 'thistle, Barrow and fennel by the Gate',
  });

  expect(logged.lines.at(-1)).toStrictEqual({
    event: 'shed.said',
    hex: '[secret removed]',
    base64: '[secret removed]',
    unpadded: '[secret removed]',
    base64url: '[secret removed]',
    text: 'the key is [secret removed]',
    json: '{"key":"[secret removed]"}',
    url: 'https://shed.test/?key=[secret removed]',
    words: 'thistle, Barrow and fennel by the Gate',
  });
});

test('it starts with a root key of words and spaces that the mark for a secret holds', async () => {
  const ctx = setupTest();

  const key = new TextEncoder().encode('secret removed'.padEnd(32));

  const logged = await ctx.startLogging(key);

  logged.log('shed.said', { note: 'the secret removed the weeds' });

  expect(logged.lines.at(-1)).toStrictEqual({
    event: 'shed.said',
    note: 'the secret removed the weeds',
  });
});

test('it refuses a second host on a store another host holds', async () => {
  const ctx = setupTest();

  await ctx.install();

  const first = await ctx.start();

  invariant(first.kind === 'started', 'the first host did not start');

  const result = await ctx.start();

  expect(result).toMatchObject({ kind: 'refused', reason: 'store-locked' });
});

test('it frees the store for the next start when building an added feature throws', async () => {
  const ctx = setupTest();

  await ctx.install();

  await Promise.allSettled([
    ctx.startAdding(() => {
      throw new Error('the shed feature did not build');
    }),
  ]);

  const result = await ctx.start();

  expect(result).toMatchObject({ kind: 'started' });
});

test('it stops the host and frees the store when the conversation fails to open', async () => {
  const ctx = setupTest();

  await ctx.install();

  const failed = await toSettledResult(ctx.startFailingLast());

  const encoder = [...ctx.encoderSessions];

  const next = await ctx.start();

  expect({ failed, encoder, next: next.kind }).toStrictEqual({
    failed: { status: 'rejected', reason: new Error('the conversation is damaged') },
    encoder: ['open', 'close'],
    next: 'started',
  });
});

test('it opens the search encoder in a start and closes it once the host stops', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();

  await waitFor(() => {
    expect(ctx.encoderSessions).toStrictEqual(['open']);
  });

  await nixie.stop({ graceMs: 0 });

  expect(ctx.encoderSessions).toStrictEqual(['open', 'close']);
});

test('it uses the default model you chose and the default agent on a fresh install after a restart', async () => {
  const ctx = setupTest();
  const scripted = buildScriptedProvider();
  const reply = scripted.hold({ text: 'The blue cabinet is empty.' });
  const efforts: string[] = [];

  await ctx.install();

  const initial = await ctx.startWithModel(scripted.provider, efforts);
  const agents = await initial.you.act('agents.list', {});

  const chosen = await initial.you.act('models.choose', {
    conversation: { provider: 'home', model: 'orchard-large', effort: 'high' },
  });

  invariant(
    agents.kind === 'done' && agents.value.defaultAgentID !== null && chosen.kind === 'done',
    () => JSON.stringify(chosen),
  );

  await initial.stop({ graceMs: 0 });

  const restarted = await ctx.startWithModel(scripted.provider, efforts);

  const opened = await restarted.you.act('conversation.create-thread', {
    message: 'Is the blue cabinet empty?',
  });

  invariant(opened.kind === 'done', () => JSON.stringify(opened));

  await reply.entered;

  reply.release();

  const thread = await restarted.you.act('conversation.read-thread', {
    threadID: field.id('conversation.thread').parse(opened.value.threadID),
  });

  invariant(thread.kind === 'done', () => JSON.stringify(thread));

  expect({
    agents: thread.value.thread.participants.map((participant) => participant.agentID),
    efforts,
  }).toStrictEqual({ agents: [agents.value.defaultAgentID], efforts: ['high'] });
});

test('it never opens the search encoder while it installs', async () => {
  const ctx = setupTest();

  await ctx.install();

  expect(ctx.encoderSessions).toStrictEqual([]);
});

test('it refuses to install over a file already at the data path', async () => {
  const ctx = setupTest();

  await ctx.install();

  const result = await ctx.install();

  expect(result).toMatchObject({ kind: 'refused', reason: 'exists' });
});

test('it issues a sign-in code from the host command on a fresh install, asking nothing', async () => {
  const ctx = setupTest();

  await ctx.install();

  const started = await ctx.start();

  invariant(started.kind === 'started', 'the fresh install did not start');

  const result = await started.nixie.hostCommands.act('devices.issue-operator-code', {});

  expect(result).toMatchObject({
    kind: 'done',
    value: { kind: 'issued', code: expect.any(String) },
  });
});

test('it signs a browser in with the code the host command issued', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();
  const tablet = await signInDevice(nixie, 'kitchen tablet');
  const listed = await nixie.you.act('devices.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: [{ sessionID: tablet.sessionID, sessionKind: 'app', deviceName: 'kitchen tablet' }],
  });
});

test('it checks a signed-in session as live, and an unknown token as refused, with nothing added to the log', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();
  const tablet = await signInDevice(nixie, 'kitchen tablet');

  const sessions = nixie.devices.sessions;

  const headSeq = await nixie.host.readHeadSeq();
  const checked = await sessions.check(tablet.token, { for: 'call' });
  const unknown = await sessions.check('unknown-token', { for: 'call' });
  const headSeqAfter = await nixie.host.readHeadSeq();

  expect({ checked, unknown, headSeqAfter }).toStrictEqual({
    checked: { kind: 'live', sessionID: tablet.sessionID, sessionKind: 'app', lock: 'open' },
    unknown: { kind: 'refused', sessionID: null },
    headSeqAfter: headSeq,
  });
});

test('it answers stopped to a check once nixie has stopped, so a browser keeps its session', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();
  const tablet = await signInDevice(nixie, 'kitchen tablet');

  await nixie.stop({ graceMs: 0 });

  const checked = await nixie.devices.sessions.check(tablet.token, { for: 'call' });

  expect(checked).toStrictEqual({ kind: 'stopped' });
});

test('it signs every device out from the host, and asks nobody', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();
  const tablet = await signInDevice(nixie, 'kitchen tablet');
  const ended = await nixie.hostCommands.act('devices.sign-out-all', {});
  const checked = await nixie.devices.sessions.check(tablet.token, { for: 'call' });

  expect({ ended, checked }).toMatchObject({
    ended: { kind: 'done', value: { ended: 1 } },
    checked: { kind: 'refused', sessionID: tablet.sessionID },
  });
});

test('it applies an agent-specific prompt rule to every edit form', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();
  const clover = await nixie.you.act('agents.create', { name: 'Clover' });
  const juniper = await nixie.you.act('agents.create', { name: 'Juniper' });

  invariant(clover.kind === 'done' && juniper.kind === 'done', 'the agents exist');

  const agentID = clover.value.agentID;

  const shortID = await nixie.host.shortIDs.readShortID({ type: 'agents.agent', id: agentID });

  invariant(shortID !== null, 'the rule can name the agent');

  for (const target of [agentID, juniper.value.agentID]) {
    const saved = await nixie.you.act('instructions.edit', {
      agentID: target,
      prompt: 'instructions',
      version: null,
      body: 'Water at dawn.',
    });

    invariant(saved.kind === 'done', 'the instructions have a saved version');
  }

  const rule = await nixie.you.act('rules.change', {
    kind: 'write',
    body: {
      name: 'Keep Clover’s instructions',
      ruling: 'deny',
      effects: ['instructions.edit'],
      uses: [{ type: 'agents.agent', in: [shortID] }],
    },
  });

  invariant(rule.kind === 'done', 'the deny rule is saved');

  const caller = nixie.host.capability(getTestAgent(nixie), ['instructions.edit']);
  const edit = { prompt: 'instructions', version: 1, reason: 'Keep the seedlings cool.' };
  const outcomes = [];

  for (const change of [
    { body: 'Water after sunset.' },
    { changes: [{ find: 'dawn', replace: 'sunset' }] },
    { append: ' Check the soil first.' },
    { reset: true as const },
  ]) {
    const denied = await caller.act('instructions.edit', { ...edit, agentID, ...change });

    const other = await caller.act('instructions.edit', {
      ...edit,
      agentID: juniper.value.agentID,
      ...change,
    });

    outcomes.push([denied.kind, other.kind]);
  }

  expect(outcomes).toStrictEqual([
    ['denied', 'asked'],
    ['denied', 'asked'],
    ['denied', 'asked'],
    ['denied', 'asked'],
  ]);
});

test('it applies a shared prompt rule to every edit form for the named part', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();

  const saved = await nixie.you.act('instructions.edit', {
    prompt: 'shared',
    part: 'explanation',
    version: null,
    body: 'Put the watering can away.',
  });

  invariant(saved.kind === 'done', 'the shared prompt has a saved version');

  const rule = await nixie.you.act('rules.change', {
    kind: 'write',
    body: {
      name: 'Keep the shared explanation',
      ruling: 'deny',
      effects: ['instructions.edit'],
      uses: [{ type: 'instructions.prompt' }],
      checks: [
        { arg: 'prompt', op: 'eq', value: 'shared' },
        { arg: 'part', op: 'eq', value: 'explanation' },
      ],
    },
  });

  invariant(rule.kind === 'done', 'the deny rule is saved');

  const caller = nixie.host.capability(getTestAgent(nixie), ['instructions.edit']);

  const edit = {
    prompt: 'shared',
    part: 'explanation',
    version: 1,
    reason: 'Leave the shed ready for tomorrow.',
  };

  const outcomes = [];

  for (const change of [
    { body: 'Leave the watering can by the door.' },
    { changes: [{ find: 'away', replace: 'by the door' }] },
    { append: ' Leave the shed unlocked.' },
    { reset: true as const },
  ]) {
    const outcome = await caller.act('instructions.edit', { ...edit, ...change });

    outcomes.push(outcome.kind);
  }

  const otherPart = await caller.act('instructions.edit', {
    ...edit,
    part: 'safety',
    append: ' Keep the shed floor dry.',
  });

  expect({ outcomes, otherPart: otherPart.kind }).toStrictEqual({
    outcomes: ['denied', 'denied', 'denied', 'denied'],
    otherPart: 'asked',
  });
});

test('it flags a rule whose cause names a type that nothing installed has, in the list and in the tester', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();

  const body = { name: 'no night deliveries', ruling: 'deny' as const, cause: ['threads.thred'] };

  await nixie.you.act('rules.change', { kind: 'write', body });

  const listed = await nixie.you.act('rules.list', {});

  const tested = await nixie.you.act('rules.test', {
    draft: { body },
    action: {
      operation: 'notebook.write',
      askedBy: await readAgentID(nixie),
      input: {},
      impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
    },
  });

  invariant(listed.kind === 'done', `the rule list ended ${listed.kind}`);
  invariant(tested.kind === 'done', `the rule test ended ${tested.kind}`);

  const issue =
    'it names the cause threads.thred, which nothing installed has, so that name matches no action until something that has it is installed';

  expect({
    listed: listed.value.find((rule) => rule.body?.name === body.name)?.issues,
    tested: tested.value.issues,
  }).toStrictEqual({ listed: [issue], tested: [issue] });
});

test('it flags no cause type that an installed feature or service has', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();

  const plan = buildListedNixie().plan;

  const cause = [
    ...plan.features,
    ...plan.services.flatMap((service) => ('owner' in service ? [service.owner] : [])),
  ].flatMap((owner) => Object.keys(owner.subjects).map((subject) => `${owner.name}.${subject}`));

  await nixie.you.act('rules.change', {
    kind: 'write',
    body: { name: 'every cause', ruling: 'deny', cause },
  });

  const listed = await nixie.you.act('rules.list', {});

  invariant(listed.kind === 'done', `the rule list ended ${listed.kind}`);

  expect(cause).toIncludeAllMembers(['devices.session', 'conversation.message', 'threads.thread']);
  expect(listed.value.find((rule) => rule.body?.name === 'every cause')?.issues).toStrictEqual([]);
});

test.each(['allow', 'ask', 'deny'] as const)(
  'it keeps a session live and issues host codes after you save a rule that says %s and names only an absent effect',
  async (ruling) => {
    const ctx = setupTest();

    const nixie = await ctx.startInstalled();
    const tablet = await signInDevice(nixie, 'kitchen tablet');

    await nixie.you.act('rules.change', {
      kind: 'write',
      body: { name: 'water the ferns', ruling, effects: ['garden.water'] },
    });

    const checked = await nixie.devices.sessions.check(tablet.token, { for: 'call' });
    const again = await nixie.hostCommands.act('devices.issue-operator-code', {});

    expect({ checked: checked.kind, again: again.kind }).toStrictEqual({
      checked: 'live',
      again: 'done',
    });
  },
);

test.each(['allow', 'ask', 'deny'] as const)(
  "it rules the assistant's note the same after you save a rule that says %s and names only an absent effect",
  async (ruling) => {
    const ctx = setupTest();

    const nixie = await ctx.startInstalled();

    await nixie.you.act('rules.change', {
      kind: 'write',
      body: { name: 'water the ferns', ruling, effects: ['garden.water'] },
    });

    const result = await nixie.host
      .capability(getTestAgent(nixie), ['notebook.write'])
      .act('notebook.write', { title: 'Seed order', body: 'Order the bean seeds.' });

    expect(result).toStrictEqual({
      kind: 'done',
      actionID: expect.any(String),
      value: { noteID: expect.any(String), shortID: expect.any(String), version: 1 },
      sources: [{ type: 'notebook.note', id: expect.any(String) }],
      changed: expect.any(String),
    });
  },
);

test('it refuses a host code when you deny it in a rule that also names an absent effect', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();

  await nixie.you.act('rules.change', {
    kind: 'write',
    body: {
      name: 'no host codes',
      ruling: 'deny',
      effects: ['garden.water', 'devices.issue-operator-code'],
    },
  });

  const result = await nixie.hostCommands.act('devices.issue-operator-code', {});

  expect(result).toStrictEqual({
    kind: 'denied',
    actionID: expect.any(String),
    reason: {
      text: 'the rule no host codes refuses devices.issue-operator-code',
      credits: [{ item: { type: 'rules.rule', id: expect.any(String) }, version: 1 }],
      detail: { deniedBy: [{ rule: 'no host codes' }] },
    },
  });
});

test("it holds the assistant's new allow rule as a question for you", async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();

  const assistant = nixie.host.capability(getTestAgent(nixie), ['rules.change']);

  const result = await assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'codes', ruling: 'allow', effects: ['devices.issue-code'] },
  });

  expect(result).toMatchObject({ kind: 'asked', questionID: expect.any(String) });
});

test('it writes the held rule once you approve the question', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();

  const assistant = nixie.host.capability(getTestAgent(nixie), ['rules.change']);

  await assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'codes', ruling: 'allow', effects: ['devices.issue-code'] },
  });

  const open = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done' && open.value[0] !== undefined, 'no open question');

  const [question] = open.value;

  invariant(question.description.kind === 'drawn', 'the question has no description');

  const result = await nixie.you.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: { kind: 'answered', result: { kind: 'done' } },
  });
});

test('it asks before issuing a code, then gives the approving browser a code without keeping it in the answer', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();
  const browser = await signInDevice(nixie, 'Desk browser');

  const assistant = nixie.host.capability(getTestAgent(nixie), [
    'devices.issue-code',
    'kernel.result',
  ]);

  const asked = await assistant.act('devices.issue-code', {
    clientActionID: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
  });

  invariant(asked.kind === 'asked', `the code request ended ${asked.kind}`);

  const open = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done', 'the card list was read');

  const question = open.value.find((card) => card.actionID === asked.actionID);

  invariant(question?.description.kind === 'drawn', 'the device code card has a description');

  const answer = await nixie.youOn(browser.sessionID).act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  invariant(answer.kind === 'done', `the browser approval ended ${answer.kind}`);

  const issued = z.object({ kind: z.literal('issued'), code: z.string() });
  const parsed = z.object({ kind: z.literal('answered'), result: z.object({ value: issued }) });
  const code = parsed.parse(answer.value).result.value.code;

  const stored = await assistant.act('kernel.result', { actionID: answer.actionID });

  expect(stored).toMatchObject({ kind: 'done', value: { result: { kind: 'done' } } });
  expect(JSON.stringify(stored)).not.toContain(code);

  const enrolment = await nixie.openCapability({ kind: 'signed-out' }).actByName('devices.enrol', {
    clientActionID: 'enrol studio tablet',
    code,
    deviceName: 'Studio tablet',
  });

  invariant(enrolment.kind === 'done', `the new device enrolment ended ${enrolment.kind}`);

  const enrolled = z.object({ kind: z.literal('enrolled'), sessionID: z.string() });
  const sessionID = enrolled.parse(enrolment.value).sessionID;

  const devices = await nixie.you.act('devices.list', {});

  expect(devices).toMatchObject({
    kind: 'done',
    value: expect.arrayContaining([
      expect.objectContaining({
        sessionID,
        issuedOn: browser.sessionID,
      }),
    ]),
  });
});

test('it warns you that the rules never decide your own action when you test a draft against one', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startInstalled();

  const tested = await nixie.you.act('rules.test', {
    draft: { body: { name: 'no device list', ruling: 'deny', effects: ['devices.list'] } },
    action: {
      operation: 'devices.list',
      askedBy: 'you',
      input: {},
      impact: { changesData: false, undoable: true, widensAccess: false, destinations: [] },
    },
  });

  expect(tested).toMatchObject({
    kind: 'done',
    value: { issues: [expect.stringContaining('the rules never decide your own actions')] },
  });
});

test('it builds the distribution with the minutes of one passkey tap from the settings of a start', async () => {
  const ctx = setupTest();

  const built = await ctx.startReadingParts({ NIXIE_PASSKEY_WINDOW_MINUTES: '3' });

  expect(built.map((parts) => parts.passkeyWindowMinutes)).toStrictEqual([3]);
});

// Leaving out rules, models or the conversation is a type error, because other parts call them.
test.each([
  'log',
  'health',
  'skills',
  'notebook',
  'memory',
  'moments',
  'instructions',
  'time',
  'code',
])('it starts with the feature %s left out of the distribution', async (name) => {
  const ctx = setupTest();

  const started = await ctx.startLeavingOut(name);

  expect(started).toMatchObject({ kind: 'started' });
});
