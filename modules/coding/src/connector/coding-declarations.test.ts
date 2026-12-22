import { expect, test } from 'bun:test';
import type { EffectDeclaration } from '@heynixie/policy/rules';
import {
  buildPolicyCall,
  readStarterDecisionPoint,
  readStarterRules,
} from '@heynixie/policy/test-utils';
import { codingDeclarations } from './coding-declarations';

function setupTest() {
  const declarations: Readonly<Record<string, EffectDeclaration>> = {
    'coding.start': codingDeclarations.start,
    'coding.spawn': codingDeclarations.spawn,
    'coding.stop': codingDeclarations.stop,
    'coding.steer': codingDeclarations.steer,
    'coding.message': codingDeclarations.message,
  };

  const findDeclaration = (tool: string) => declarations[tool] ?? null;

  return {
    decide: readStarterDecisionPoint(findDeclaration),
    decideWithKnownHost: readStarterDecisionPoint(findDeclaration, {
      readInputs: () =>
        Promise.resolve({
          rules: readStarterRules(),
          places: [
            {
              placeID: 'p-code',
              shortID: 'p-code',
              key: { kind: 'site', domain: 'code.example.org', subdomains: false },
              mark: 'known',
              name: null,
            },
          ],
          tools: new Map(),
        }),
    }),
  };
}

test('it writes coding input locally and sends only on the bound session', () => {
  expect([
    codingDeclarations.messageCall.effects,
    codingDeclarations.steerCall.effects,
    codingDeclarations.message.effects,
    codingDeclarations.steer.effects,
    codingDeclarations.watch.effects,
  ]).toStrictEqual([['write'], ['write'], ['send'], ['send'], ['schedule']]);
});

test.each([
  {
    label: 'a start whose repository names no host',
    tool: 'coding.start',
    toolList: ['coding.start'],
    args: { name: 'Login fix', brief: 'Fix it.', repo: { url: 'x', ref: 'main' } },
    destinations: [],
    outcome: 'ask',
    rule: null,
  },
  {
    label: 'a join of a running session',
    tool: 'coding.start',
    toolList: ['coding.start'],
    args: { name: 'Billing', brief: 'Watch it.', session: 'cs4k' },
    destinations: ['atc:cloud.3f9a1c2e.7c1d0e55'],
    outcome: 'ask',
    rule: null,
  },
  {
    label: 'the spawn that a start queued',
    tool: 'coding.spawn',
    toolList: ['coding.spawn'],
    args: { name: 'Login fix', prompt: 'Fix it.' },
    destinations: [],
    outcome: 'allow',
    rule: 'allow-coding-spawns',
  },
  {
    label: 'a steer of a bound session',
    tool: 'coding.steer',
    toolList: ['coding.steer'],
    args: { session: 'atc:cloud.3f9a1c2e.1', text: 'Go on.' },
    destinations: ['atc:cloud.3f9a1c2e.1'],
    outcome: 'allow',
    rule: 'allow-coding-input',
  },
  {
    label: 'a note to a bound session',
    tool: 'coding.message',
    toolList: ['coding.message'],
    args: { session: 'atc:cloud.3f9a1c2e.1', text: 'FYI.' },
    destinations: ['atc:cloud.3f9a1c2e.1'],
    outcome: 'allow',
    rule: 'allow-coding-input',
  },
  {
    label: 'a stop of a session that nixie started',
    tool: 'coding.stop',
    toolList: ['coding.stop'],
    args: { session: 'atc:cloud.3f9a1c2e.1', origin: 'started' },
    destinations: ['atc:cloud.3f9a1c2e.1'],
    outcome: 'allow',
    rule: 'allow-stop-started-sessions',
  },
  {
    label: 'a stop of a started session that its task does not hold',
    tool: 'coding.stop',
    toolList: ['coding.stop'],
    args: { session: 'atc:cloud.3f9a1c2e.2', origin: 'started' },
    destinations: ['atc:cloud.3f9a1c2e.2'],
    outcome: 'allow',
    rule: 'allow-stop-started-sessions',
  },
])('it decides $label as $outcome, under the starter rule $rule', async (row) => {
  const ctx = setupTest();

  const decided = await ctx.decide(
    buildPolicyCall({
      tool: row.tool,
      toolList: row.toolList,
      context: 'task',
      sources: ['task'],
      args: row.args,
      destinations: row.destinations.map((value) => ({ value })),
    }),
  );

  expect({
    outcome: decided.decision.outcome,
    rule: decided.decision.rule?.id ?? null,
  }).toStrictEqual({
    outcome: row.outcome,
    rule: row.rule,
  });
});

test('it allows a coding start on a host you know whatever the source of its text, under the starter rule for coding sessions', async () => {
  const ctx = setupTest();

  const decided = await ctx.decideWithKnownHost(
    buildPolicyCall({
      tool: 'coding.start',
      toolList: ['coding.start'],
      sources: ['outside'],
      args: {
        name: 'Login fix',
        brief: 'Fix it.',
        repo: { url: 'https://code.example.org/acme/garden.git', ref: 'main' },
      },
      destinations: [{ value: 'code.example.org' }],
    }),
  );

  expect({ outcome: decided.decision.outcome, rule: decided.decision.rule?.id }).toStrictEqual({
    outcome: 'allow',
    rule: 'allow-coding-spawns',
  });
});
