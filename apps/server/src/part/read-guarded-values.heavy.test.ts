import { expect, test } from 'bun:test';
import { createOwnValueSet } from '@heynixie/credentials';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { buildMockJsonToolDefinition, testToolTextValues } from '@heynixie/tools/test-utils';
import { startTestVault } from '@heynixie/vault/test-utils';
import invariant from 'tiny-invariant';
import { buildGuardedOptions } from './read-guarded-values';

async function setupTest() {
  const api = await startTestVault();

  const ownValues = createOwnValueSet();

  const add = async (password: string) => {
    const added = await api.vault.addEntry({
      label: `entry for ${password.length} characters`,
      origins: ['https://library.example.org'],
      username: null,
      password,
      group: undefined,
      isAssistantOwned: false,
      guard: () => Promise.resolve(true),
    });

    invariant(added.kind === 'added', 'the entry is added');

    return added.account;
  };

  return {
    add,
    ownValues,

    // the text as the model reads it when a tool returns it, through the recorder that the server wires
    scrub: async (text: string) => {
      const tool = buildMockJsonToolDefinition({
        name: 'web.fetch',
        declaration: { effects: ['fetch'], results: { text: 'untrusted' } },
        run: () => Promise.resolve({ status: 'ok', result: { text } }),
      });

      const registry = buildToolRegistry([tool], testToolTextValues);

      const result = await runToolCall(
        { tool: 'web.fetch', input: { query: 'page' }, toolUseID: null },
        {
          runID: 'run-1',
          thread: 'conversation',
          logThread: 'conversation',
          tools: ['web.fetch'],
          model: { model: 'claude-test-1', profile: 'chat-direct' },
        },
        {
          registry,
          decide: readStarterDecisionPoint(() => tool.declaration),
          log: api.context.log,
          definitions: api.context.definitions,
          queue: {
            enqueue: () => Promise.reject(new Error('a direct call queues nothing')),
            readOpenRepeat: () => Promise.resolve(null),
            readOpenAsk: () => Promise.resolve(null),
            waitForOutcome: () => Promise.resolve(null),
          },
          queuedWaitMs: 1000,
          guarded: buildGuardedOptions(ownValues, () => api.vault.guard, 8),
        },
      );

      const block = result.content.find((candidate) => candidate.type === 'text');

      invariant(block?.type === 'text', 'the result holds a text block');

      // the block fences the text as untrusted, on a line of its own before and after it
      return block.text.split('\n').slice(1, -1).join('\n');
    },
    readURLRefusal: (url: string) => api.vault.guard.readURLRefusal(url),
  };
}

test('it leaves the text, the URL and the page ID of a page alone when the vault holds a password of "e"', async () => {
  const ctx = await setupTest();

  await ctx.add('e');

  const page = {
    text: 'The leaves are green here, even in the shed.',
    url: 'https://example.test/leaves/seven',
    page: 'pg_7e2e4e',
  };

  const scrubbed = await ctx.scrub(JSON.stringify(page));

  expect(JSON.parse(scrubbed)).toStrictEqual(page);
});

test('it does not refuse a URL that holds an "e" when the vault holds a password of "e"', async () => {
  const ctx = await setupTest();

  await ctx.add('e');

  const reason = await ctx.readURLRefusal('https://elsewhere.example.net/leaves?e=e');

  expect(reason).toBeNull();
});

test('it gives a fresh fetch and a stored page the vault marker for a password the page shows', async () => {
  const ctx = await setupTest();
  const account = await ctx.add('Zk3-plain-password-77');

  await ctx.add('e');

  const fresh = await ctx.scrub('Welcome. Your password is Zk3-plain-password-77, keep it.');
  const stored = await ctx.scrub('Welcome. Your password is Zk3-plain-password-77, keep it.');

  expect([fresh, stored]).toStrictEqual([
    `Welcome. Your password is [vault password removed: ${account}], keep it.`,
    `Welcome. Your password is [vault password removed: ${account}], keep it.`,
  ]);
});

test('it cuts a value that nixie holds as its own with the server marker', async () => {
  const ctx = await setupTest();

  ctx.ownValues.add({ group: 'impd_token', name: 'push', value: 'own-token-value-123' });

  const scrubbed = await ctx.scrub('header own-token-value-123 end');

  expect(scrubbed).toBe('header [secret removed] end');
});
