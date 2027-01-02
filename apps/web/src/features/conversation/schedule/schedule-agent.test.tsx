import { expect, test } from 'bun:test';
import type { ThreadAgentsRead } from '../../../system/modules/types.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
import { ScheduleAgent } from './schedule-agent.tsx';

interface Setup {
  readonly actorID: string;
  readonly field: string;
  readonly agentID?: string;
  readonly agents: Partial<ThreadAgentsRead>;
}

function setupTest(setup: Setup) {
  const stub = buildStubNixie({
    'kernel.actors': [{ id: 'actor-helper', label: 'Wicker', role: 'assistant' }],
    'kernel.result': {
      input: {
        kind: 'present',
        value: {
          message: 'Check the watering can',
          when: { at: 1_800_000_000_000 },
          ...(setup.agentID === undefined ? {} : { agentID: setup.agentID }),
        },
      },
      result: null,
    },
  });

  const rendered = render(
    <ScheduleAgent actionID="action-1" actorID={setup.actorID} field={setup.field} />,
    {
      nixie: stub.nixie,
      modules: [
        {
          name: 'garden',
          useThreadAgents: () => ({
            agents: undefined,
            isError: false,
            refetch: () => {},
            ...setup.agents,
          }),
        },
      ],
    },
  );

  return { stub, rendered };
}

test.each([
  {
    name: 'the agent that the request names',
    actorID: 'actor-helper',
    agentID: 'beech',
    field: 'beech',
    agents: { agents: [{ name: 'Beech', agentID: 'beech', state: 'active' }] },
    shown: 'Beech',
  },
  {
    name: 'a retired agent by its name',
    actorID: 'actor-helper',
    agentID: 'beech',
    field: 'beech',
    agents: { agents: [{ name: 'Beech', agentID: 'beech', state: 'retired' }] },
    shown: 'Beech',
  },
  {
    name: 'an agent with no name',
    actorID: 'actor-helper',
    agentID: 'beech',
    field: 'beech',
    agents: { agents: [{ name: null, agentID: 'beech', state: 'active' }] },
    shown: 'Unnamed agent',
  },
  {
    name: 'an agent that is gone',
    actorID: 'actor-helper',
    agentID: 'beech',
    field: 'beech',
    agents: { agents: [] },
    shown: 'An agent that no longer exists',
  },
  {
    name: 'agents that still load',
    actorID: 'actor-helper',
    agentID: 'beech',
    field: 'beech',
    agents: {},
    shown: 'Loading the agent',
  },
  {
    name: 'agents that did not load',
    actorID: 'actor-helper',
    agentID: 'beech',
    field: 'beech',
    agents: { isError: true },
    shown: 'The agent’s name did not load',
  },
  {
    name: 'the agent that asked when the request names none',
    actorID: 'actor-helper',
    agentID: undefined,
    field: 'The requesting agent. Your requests use the default agent (beech).',
    agents: { agents: [{ name: 'Beech', agentID: 'beech', state: 'active' }] },
    shown: 'Wicker',
  },
  {
    name: 'your default agent when you asked and named none',
    actorID: 'actor-you',
    agentID: undefined,
    field: 'The requesting agent. Your requests use the default agent (beech).',
    agents: {
      agents: [{ name: 'Beech', agentID: 'beech', state: 'active' }],
      defaultAgentID: 'beech',
    },
    shown: 'Beech, your default agent',
  },
])('it shows $name', async (row) => {
  const ctx = setupTest({
    actorID: row.actorID,
    field: row.field,
    agents: row.agents,
    ...(row.agentID === undefined ? {} : { agentID: row.agentID }),
  });

  const shown = await ctx.rendered.findByText(row.shown);

  expect(shown.textContent).toBe(row.shown);
});

test('it says that the agent loads while the request loads', async () => {
  const ctx = setupTest({
    actorID: 'actor-helper',
    agentID: 'beech',
    field: 'beech',
    agents: { agents: [{ name: 'Beech', agentID: 'beech', state: 'active' }] },
  });

  expect(ctx.rendered.getByText('Loading the agent')).toBeVisible();

  const name = await ctx.rendered.findByText('Beech');

  expect(name).toBeVisible();
});

test('it names the agent from the recorded field when the request does not load', async () => {
  const ctx = setupTest({
    actorID: 'actor-helper',
    agentID: 'beech',
    field: 'beech',
    agents: { agents: [{ name: 'Beech', agentID: 'beech', state: 'active' }] },
  });

  ctx.stub.updateResult('kernel.result', { kind: 'unreachable', operation: 'kernel.result' });

  const name = await ctx.rendered.findByText('Beech');

  expect(name).toBeVisible();
});
