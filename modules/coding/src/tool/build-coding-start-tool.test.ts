import { expect, test } from 'bun:test';
import type { JSONObject } from '@heynixie/log/records';
import {
  buildPolicyCall,
  buildRuleEntry,
  readStarterDecisionPoint,
} from '@heynixie/policy/test-utils';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { codingDeclarations } from '../connector/coding-declarations';
import { buildCodingStartInput } from '../start/build-coding-start-input';
import { startTestCoding } from '../test-utils';

async function setupTest() {
  const ctx = await startTestCoding();

  const tool = ctx.tools.get('coding.start');

  invariant(tool?.resolveDestinations, 'coding.start resolves its destinations');

  const resolveDestinations = tool.resolveDestinations;

  return {
    ...ctx,
    tool,
    resolveDestinations: (input: JSONObject) =>
      resolveDestinations(
        { name: 'garden', brief: 'Tidy the garden code.', ...input },
        buildMockToolContext({ run: { thread: 'conversation' } }),
      ),
    listSessionID: async () => {
      const claim = await ctx.claimConversation();
      const listed = await ctx.callTool(claim, 'coding.list_sessions', {});

      return /"id":"(?<id>[^"]+)"/u.exec(JSON.stringify(listed.outcome))?.groups?.['id'] ?? '';
    },
  };
}

test('it advertises coding.start as a plain object with no oneOf, anyOf, allOf or not at its root', async () => {
  const ctx = await setupTest();

  expect(ctx.tool.input).toMatchObject({ type: 'object' });
  expect(Object.keys(ctx.tool.input)).not.toIncludeAnyMembers(['oneOf', 'anyOf', 'allOf', 'not']);
});

test.each([
  { form: 'an HTTPS URL', url: 'https://code.example.org/acme/garden.git' },
  { form: 'an SSH address', url: 'git@code.example.org:acme/garden.git' },
  { form: 'an SSH URL', url: 'ssh://git@code.example.org/acme/garden.git' },
  { form: 'an SSH address with no user', url: 'code.example.org:acme/garden.git' },
])('it names the host of a repository given as $form as the start destination', async (row) => {
  const ctx = await setupTest();
  const resolved = await ctx.resolveDestinations({ repo: { url: row.url, ref: 'main' } });

  expect(resolved).toStrictEqual({ status: 'ok', destinations: [{ value: 'code.example.org' }] });
});

test('it names a repository with no host by its whole address, which no host rule covers', async () => {
  const ctx = await setupTest();

  const resolved = await ctx.resolveDestinations({
    repo: { url: 'file:///srv/garden.git', ref: 'main' },
  });

  expect(resolved).toStrictEqual({
    status: 'ok',
    destinations: [{ value: 'file:///srv/garden.git' }],
  });
});

test('it asks before a start whose repository names no destination, whatever the allow rules say', async () => {
  const ctx = await setupTest();
  const resolved = await ctx.resolveDestinations({ repo: { ref: 'main' } });

  invariant(resolved.status === 'ok');

  const decide = readStarterDecisionPoint(() => codingDeclarations.start, {
    extraRules: [
      buildRuleEntry('allow-every-coding-start', {
        outcome: 'allow',
        effects: ['coding_start'],
        destinations: ['*'],
      }),
    ],
  });

  const decided = await decide(
    buildPolicyCall({
      tool: 'coding.start',
      toolList: ['coding.start'],
      effects: ['coding_start'],
      args: {},
      destinations: resolved.destinations,
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'ask' });
});

test('it names the joined session, prefixed with the adapter ID, as the join destination', async () => {
  const ctx = await setupTest();

  ctx.adapter.addSession({ id: 'cloud.3f9a1c2e.7c1d0e55', name: 'billing refactor' });

  const shortID = await ctx.listSessionID();
  const resolved = await ctx.resolveDestinations({ session: shortID });

  expect(resolved).toStrictEqual({
    status: 'ok',
    destinations: [{ value: 'atc:cloud.3f9a1c2e.7c1d0e55' }],
  });
});

test('it describes the configured wake events separately for starts and joins', async () => {
  const ctx = await setupTest();

  const schema = buildCodingStartInput({
    ...ctx.coding.settings,
    wake: { started: ['progress'], joined: [] },
  }).toJSONSchema();

  expect(schema).toMatchObject({
    properties: {
      wake: {
        description: expect.stringContaining(
          'Defaults for a new session: ["progress"]. Defaults when joining: [].',
        ),
      },
    },
  });
});
