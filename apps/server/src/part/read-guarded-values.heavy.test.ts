import { expect, test } from 'bun:test';
import { startTestLog } from '@heynixie/connectors/test-utils';
import { buildWebFetchTool, makeFetchBackoff } from '@heynixie/connectors/web';
import { createOwnValueSet } from '@heynixie/credentials';
import type { JSONObject } from '@heynixie/log/records';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { testToolTextValues } from '@heynixie/tools/test-utils';
import { startTestVault } from '@heynixie/vault/test-utils';
import type { PageReply } from '@heynixie/wire/fetch';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { makePageGuard } from './make-page-guard';
import { buildGuardedOptions } from './read-guarded-values';

async function setupTest() {
  const pageResultSchema = z.looseObject({
    url: z.string(),
    page: z.string().nullable(),
    text: z.string().nullable(),
  });

  const api = await startTestVault();
  const fetchLog = await startTestLog();

  const clock = createFakeClock({ startMs: 1_000_000 });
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

    // The result of a web.fetch call as the model reads it: the real web fetch tool, with the page
    // guard the server wires, run through the recorder the server wires. The page has a part limit
    // of `partBytes`.
    fetch: async (reply: PageReply, input: JSONObject, partBytes = 20_000) => {
      const tool = buildWebFetchTool(() => Promise.resolve(reply), {
        log: fetchLog,
        textBytes: partBytes,
        linkPathChars: 24,
        pageStoreBytes: 20_971_520,
        imageLongEdge: 1568,
        backoff: makeFetchBackoff({ backoffMs: 30_000, backoffCapMs: 300_000, clock }),
        backoffWaitMs: 5000,
        cacheMs: 0,
        findSecret: () => null,
        isOwnerTyped: () => Promise.resolve(false),
        logger: () => {},
        secretTypedURLCovers: 'redirects',
        clock,
        readGuard: () => makePageGuard(ownValues, () => api.vault.guard, 8),
      });

      const registry = buildToolRegistry([tool], testToolTextValues);

      const result = await runToolCall(
        { tool: 'web.fetch', input, toolUseID: null },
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
            readRepeat: () => Promise.resolve(null),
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

      // the block fences the result as untrusted, on a line of its own before and after it
      return pageResultSchema.parse(JSON.parse(block.text.split('\n').slice(1, -1).join('\n')));
    },
    readURLRefusal: (url: string) => api.vault.guard.readURLRefusal(url),
  };
}

test('it leaves the text and URL of a page alone, fresh and re-read, when the vault holds a password of "e"', async () => {
  const ctx = await setupTest();

  await ctx.add('e');

  const reply: PageReply = {
    kind: 'page',
    retryAfterMs: null,
    isGated: true,
    url: 'https://example.test/leaves/seven',
    status: 200,
    contentType: 'text/plain',
    text: 'The leaves are green here, even in the shed.',
    links: [],
    isTruncated: false,
    blocked: null,
  };

  const fresh = await ctx.fetch(reply, { url: 'https://example.test/leaves/seven' });
  const reread = await ctx.fetch(reply, { page: fresh.page, part: 1 });

  expect([fresh, reread]).toStrictEqual([
    expect.objectContaining({
      url: 'https://example.test/leaves/seven',
      contentType: 'text/plain',
      text: 'The leaves are green here, even in the shed.',
    }),
    expect.objectContaining({
      url: 'https://example.test/leaves/seven',
      page: fresh.page,
      text: 'The leaves are green here, even in the shed.',
    }),
  ]);
});

test('it does not refuse a URL that holds an "e" when the vault holds a password of "e"', async () => {
  const ctx = await setupTest();

  await ctx.add('e');

  const reason = await ctx.readURLRefusal('https://elsewhere.example.net/leaves?e=e');

  expect(reason).toBeNull();
});

test('it gives a fresh fetch and a re-read of the page the vault marker for a password the page shows', async () => {
  const ctx = await setupTest();
  const account = await ctx.add('Zk3-plain-password-77');

  const reply: PageReply = {
    kind: 'page',
    retryAfterMs: null,
    isGated: true,
    url: 'https://library.example.org/welcome',
    status: 200,
    contentType: 'text/plain',
    text: 'Welcome. Your password is Zk3-plain-password-77, keep it.',
    links: [],
    isTruncated: false,
    blocked: null,
  };

  const fresh = await ctx.fetch(reply, { url: 'https://library.example.org/welcome' });
  const reread = await ctx.fetch(reply, { page: fresh.page, part: 1 });

  expect([fresh.text, reread.text]).toStrictEqual([
    `Welcome. Your password is [vault password removed: ${account}], keep it.`,
    `Welcome. Your password is [vault password removed: ${account}], keep it.`,
  ]);
});

test('it cuts a value nixie holds as its own that a page splits across 2 parts', async () => {
  const ctx = await setupTest();

  ctx.ownValues.add({ group: 'impd_token', name: 'push', value: 'own-token-value-123' });

  const reply: PageReply = {
    kind: 'page',
    retryAfterMs: null,
    isGated: true,
    url: 'https://example.test/config',
    status: 200,
    contentType: 'text/plain',
    text: `${'a'.repeat(20)}own-token-value-123${'b'.repeat(10)}`,
    links: [],
    isTruncated: false,
    blocked: null,
  };

  const first = await ctx.fetch(reply, { url: 'https://example.test/config' }, 30);
  const second = await ctx.fetch(reply, { page: first.page, part: 2 }, 30);

  expect(`${String(first.text)}${String(second.text)}`).toBe(
    `${'a'.repeat(20)}[secret removed]${'b'.repeat(10)}`,
  );
});
