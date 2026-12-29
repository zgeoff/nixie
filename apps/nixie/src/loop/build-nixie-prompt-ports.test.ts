import { expect, test } from 'bun:test';
import { startGarden } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { instructions } from '@heynixie/instructions';
import type { PromptProfile, ThreadPromptPorts } from '@heynixie/instructions';
import invariant from 'tiny-invariant';
import { LISTED_ACTORS } from '../start/constants.ts';

async function setupTest(asks: readonly string[] = []) {
  const copied: string[] = [];
  const secret = 'invented-greenhouse-access-key';

  const ctx = await startGarden({
    asks,
    secret,
    sendsBytes: true,
    onRequestSent: (sent) => {
      copied.push(new TextDecoder().decode(sent.body));
    },
    buildFeatures: () => {
      const profile: PromptProfile = {
        agentID: 'assistant',
        name: 'Orchard keeper',
        persona: null,
        instructions: null,
        version: 1,
        usesLegacyPersona: true,
      };

      const ports: ThreadPromptPorts = {
        renderPolicy: (_wired, input) =>
          Promise.resolve({
            kind: asks.includes(input.operation) ? 'ask' : 'allow',
            reason: { text: 'The garden says so.', credits: [] },
          }),
        subjects: { thread: 'threads.thread' },
        readProfile: (_wired, _caller, agentID) => {
          const selected = agentID === profile.agentID ? profile : null;

          return Promise.resolve(selected);
        },
        listSelections: () => Promise.resolve({ defaultAgentID: profile.agentID, agents: [] }),
        readSelection: (_wired, _caller, selection) => {
          const thread =
            selection.threadID === null ? null : { id: selection.threadID, otherAgents: [] };

          return Promise.resolve({
            owner: { name: 'Gardener' },
            profile,
            thread,
            memory: 'off',
            tools: [],
            features: [],
            canSend: false,
            canEndSilently: true,
            hasReminders: false,
          });
        },
      };

      const prompts = instructions({
        threads: ports,
        isOwner: (actor) => actor.id === LISTED_ACTORS.owner.id,
      });

      return {
        features: [prompts.withRender],
        services: [],
        operations: ['instructions.render-reference'],
        liveToolResults: prompts.renderResults,
      };
    },
  });

  await ctx.openPlot(CONVERSATION_THREAD_ID);

  return { ...ctx, copied, secret };
}

test('it shows the signed form and renders the same prompt as the client for a selected thread', async () => {
  const ctx = await setupTest();

  const input = { agentID: 'assistant', threadID: CONVERSATION_THREAD_ID };

  const client = await ctx.act('instructions.render', input);

  invariant(client.kind === 'done', 'the client can preview this prompt');

  ctx.script(
    { toolUses: [{ name: 'instructions_render', input }] },
    { text: 'I read the preview.' },
  );

  await ctx.say('Show me the current prompt.');
  await ctx.settle();

  const tool = ctx.requests[0]?.tools.find((one) => one.name === 'instructions_render');

  expect(tool?.inputSchema).toMatchObject({
    required: ['agentID'],
    properties: {
      agentID: { type: 'string' },
      threadID: { type: 'string' },
      draft: { anyOf: expect.any(Array) },
    },
    additionalProperties: false,
  });

  const result = ctx.requests[1]?.messages.find((message) => message.role === 'result');

  expect(result).toMatchObject({
    name: 'instructions_render',
    isError: false,
  });

  invariant(result?.role === 'result', 'the model received its preview');

  const body = result.text.split('\n').at(-2);

  invariant(body !== undefined, 'the preview is inside a fenced block');

  const preview: unknown = JSON.parse(body);

  expect(preview).toStrictEqual(client.value);
});

test('it delivers an approved draft in the current turn and keeps none of its text', async () => {
  const ctx = await setupTest(['instructions.render-reference']);

  const draft = 'Tabulate the plum harvest by basket size.';

  ctx.script({
    toolUses: [
      {
        name: 'instructions_render',
        input: {
          agentID: 'assistant',
          draft: { version: null, instructions: `${draft} ${ctx.secret}` },
        },
      },
    ],
  });

  await ctx.say('Preview a change.');
  await ctx.settle();

  const waiting = ctx.requests.length;

  ctx.script({ text: 'I read the draft preview.' });

  await ctx.approve();
  await ctx.settle();

  const continuation = ctx.requests[1]?.messages.find((message) => message.role === 'result');

  const opened = await ctx.readOpenedLog();

  expect(waiting).toBe(1);

  expect(continuation).toMatchObject({
    name: 'instructions_render',
    isError: false,
    text: expect.stringContaining(draft),
  });

  expect(ctx.sentBodies[1]).toContain(draft);
  expect(ctx.sentBodies[1]).not.toContain(ctx.secret);
  expect(ctx.copied).toHaveLength(1);
  expect(JSON.stringify(ctx.copied)).not.toContain(draft);
  expect(JSON.stringify(opened)).not.toContain(draft);

  const transcript = await ctx.readTranscript();

  expect(JSON.stringify(transcript)).not.toContain(draft);
});

test('it delivers the pinned prompt when a newer version is saved before delivery', async () => {
  const ctx = await setupTest();

  const original = 'Count the baskets in the seed shed.';
  const updated = 'Measure the longest honeysuckle vine.';

  const saved = await ctx.act('instructions.edit', {
    agentID: 'assistant',
    prompt: 'instructions',
    body: original,
    version: null,
  });

  invariant(saved.kind === 'done', 'the original prompt was saved');

  ctx.hooks.acted = async () => {
    const edit = await ctx.act('instructions.edit', {
      agentID: 'assistant',
      prompt: 'instructions',
      body: updated,
      version: 1,
    });

    invariant(edit.kind === 'done', 'the prompt edit took effect after the preview was settled');
  };

  ctx.script(
    {
      toolUses: [{ name: 'instructions_render', input: { agentID: 'assistant' } }],
    },
    { text: 'I checked the result.' },
  );

  await ctx.say('Preview the current prompt.');
  await ctx.settle();

  const result = ctx.requests[1]?.messages.find((message) => message.role === 'result');

  invariant(result?.role === 'result', 'the model received its preview');

  expect({
    name: result.name,
    isError: result.isError,
    hasOriginal: result.text.includes(original),
    hasUpdate: result.text.includes(updated),
  }).toStrictEqual({
    name: 'instructions_render',
    isError: false,
    hasOriginal: true,
    hasUpdate: false,
  });
});

test.each([true, false])(
  'it recovers a preview approval after restarting with draft present %s',
  async (withDraft) => {
    const ctx = await setupTest(['instructions.render-reference']);

    const draft = 'Group the crates by their painted symbol.';

    ctx.script({
      toolUses: [
        {
          name: 'instructions_render',
          input: {
            agentID: 'assistant',
            ...(withDraft ? { draft: { version: null, instructions: draft } } : {}),
          },
        },
      ],
    });

    await ctx.say('Preview the prompt.');
    await ctx.settle();
    await ctx.restart();

    ctx.script({ text: 'I checked the result.' });

    await ctx.approve();
    await ctx.settle();

    const result = ctx.requests[1]?.messages.find((message) => message.role === 'result');
    const text = withDraft ? 'refused' : 'Orchard keeper';

    const opened = await ctx.readOpenedLog();

    expect(result).toMatchObject({
      name: 'instructions_render',
      text: expect.stringContaining(text),
      isError: withDraft,
    });

    expect(JSON.stringify(opened)).not.toContain(draft);
  },
);
