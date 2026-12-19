import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { startReplayProcess } from '@heynixie/replay-process';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import { startScriptHost } from './start-script-host.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-script-'));
  const asked: string[] = [];
  const scripted = buildScriptedProvider();
  const replaying = startReplayProcess();

  const nixie = await startScriptHost({
    dataPath: join(folder, 'nixie.db'),
    serviceURL: 'http://post.test',
    provider: scripted.provider,
    replay: replaying.replay,
    fetch: (url, init) => {
      asked.push(`${url.pathname} ${typeof init.body === 'string' ? init.body : ''}`.trim());

      return Promise.resolve(new Response('sent'));
    },
  });

  onTestFinished(async () => {
    await nixie.stop();
    await replaying.stop();

    rmSync(folder, { recursive: true, force: true });
  });

  return {
    ...nixie,
    asked,
    requests: scripted.requests,
    readTaskRequests: () =>
      scripted.requests.filter((request) => request.system.includes('Weed the beds')),
    push: scripted.push,

    // The model runs the script in the conversation, then says ok to whatever comes.
    runScript: async (code: string) => {
      scripted.push(
        { calls: [{ name: 'scripts_run', input: { code } }] },
        ...Array.from({ length: 10 }, () => ({ text: 'ok' })),
      );

      await nixie.post('Go.');
    },
    readLast: async () => {
      const heard = await nixie.readHeard();

      return heard.at(-1) ?? '';
    },
  };
}

test('it offers the same operations as regular tools and in a script, in one app', async () => {
  const ctx = await setupTest();

  ctx.push({ calls: [{ name: 'reminders_list', input: {} }] });

  await ctx.runScript(`
    const help = await nixie.scripts.help({});
    return [...help.matchAll(/^nixie\\.([a-zA-Z]+\\.[a-zA-Z]+):/gmu)].map((found) => found[1]);
  `);

  await waitFor(async () => {
    const heard = await ctx.readLast();

    expect(heard).toContain('returned');
  });

  const last = await ctx.readLast();

  const offered = ctx.requests[0]?.tools ?? [];

  const named = offered
    .map((tool) => tool.name)
    .filter((name) => !['scripts_run', 'end_silently'].includes(name));

  const inScript = [...last.matchAll(/[a-zA-Z]+\.[a-zA-Z]+(?=\\?")/gu)].map((found) =>
    found[0].replace('.', '_').replaceAll(/[A-Z]/gu, (letter) => `_${letter.toLowerCase()}`),
  );

  // The script's own lookup is in its report.
  expect(inScript.filter((name) => name !== 'scripts_help').toSorted()).toStrictEqual(
    named.toSorted(),
  );

  expect(offered.find((tool) => tool.name === 'scripts_run')?.description).toContain(
    'nixie.scripts.help(',
  );
});

test('it sends two identical letters as two actions, and asks about each', async () => {
  const ctx = await setupTest();

  await ctx.runScript(`
    const letter = { to: 'robin@garden.test', text: 'A test' };
    return [await nixie.post.letter(letter), await nixie.post.letter(letter)];
  `);

  for (const sent of [1, 2]) {
    await waitFor(async () => {
      const questions = await ctx.readQuestions();

      expect(questions).toHaveLength(1);
    });

    await ctx.answer('approve');

    await waitFor(() => {
      expect(ctx.asked).toHaveLength(sent);
    });
  }

  await waitFor(async () => {
    const heard = await ctx.readLast();

    expect(heard).toContain('returned');
  });

  expect(ctx.asked[0]).toBe(ctx.asked[1] ?? '');
});

test('it takes the same path when the clock or chance decides, and gives no other source of either', async () => {
  const ctx = await setupTest();

  await ctx.runScript(`
    const first = [Date.now(), new Date().getTime(), Math.random(), Math.random()];
    await nixie.post.letter({ to: 'robin@garden.test', text: JSON.stringify(first) });
    return { first, others: [typeof crypto, typeof console, typeof setTimeout, typeof fetch, typeof process] };
  `);

  await waitFor(async () => {
    const questions = await ctx.readQuestions();

    expect(questions).toHaveLength(1);
  });

  await ctx.answer('approve');

  await waitFor(async () => {
    const heard = await ctx.readLast();

    expect(heard).toContain('returned');
  });

  const last = await ctx.readLast();

  const letter = z
    .object({ text: z.string() })
    .parse(JSON.parse(String(ctx.asked[0]).replace('/letters ', '')));

  expect(last.replaceAll('\\', '')).toContain(letter.text);
  expect(last.match(/undefined/gu)).toHaveLength(5);
});

test('it lets a script of a task do only what the task may, and judges each action by the rules', async () => {
  const ctx = await setupTest();

  const code = `
    const help = await nixie.scripts.help({});
    let refused = null;
    try { await nixie.reminders.set({ text: 'Weed', dueAtMs: Date.now() + 9e6 }); } catch (error) { refused = error.kind; }
    return { hasPost: help.includes('nixie.post.'), canStart: help.includes('nixie.tasks.start'), refused };
  `;

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no reminders', ruling: 'deny', effects: ['reminders.set'] },
  });

  expect(written.kind).toBe('done');

  ctx.push(
    {
      calls: [{ name: 'scripts_run', input: { code } }],
      when: (request) => request.system.includes('Weed the beds') && request.messages.length === 1,
    },
    ...Array.from({ length: 10 }, () => ({ text: 'Done.' })),
  );

  const started = await ctx.owner.act('tasks.start', { name: 'Weed the beds', brief: 'Weed.' });

  expect(started.kind).toBe('done');

  await waitFor(() => {
    const results = ctx.readTaskRequests().at(-1)?.messages;

    expect(JSON.stringify(results).replaceAll('\\', '')).toContain(
      '{"hasPost":false,"canStart":false,"refused":"denied"}',
    );
  });
});

test('it refuses an action whose result nixie does not keep, before it runs', async () => {
  const ctx = await setupTest();

  await ctx.runScript(`
    try { return await nixie.post.code(); } catch (error) { return error.message; }
  `);

  await waitFor(async () => {
    const heard = await ctx.readLast();

    expect(heard).toContain('keeps no result of post.code');
  });

  expect(ctx.asked).toStrictEqual([]);
});

test('it goes on when the user says no, and one action that waits holds up no other', async () => {
  const ctx = await setupTest();

  await ctx.runScript(`
    const letter = nixie.post.letter({ to: 'robin@garden.test', text: 'Hi' }).catch((error) => error.kind);
    const set = nixie.reminders.set({ text: 'Weed', dueAtMs: Date.now() + 9e6 }).then(() => 'set');
    const first = await Promise.race([letter, set]);
    return { first, all: await Promise.all([letter, set]) };
  `);

  await waitFor(async () => {
    const questions = await ctx.readQuestions();

    expect(questions).toHaveLength(1);
  });

  await ctx.answer('reject');

  await waitFor(async () => {
    const last = await ctx.readLast();

    expect(last.replaceAll('\\', '')).toContain('{"first":"set","all":["rejected","set"]}');
  });
});

test('it keeps what a script returns from a private note private', async () => {
  const ctx = await setupTest();

  await ctx.runScript(`
    const made = await nixie.notebook.write({ title: 'Own', body: 'Between us', isPrivate: true });
    return (await nixie.notebook.read({ noteID: made.noteID })).note.body;
  `);

  await waitFor(() => {
    expect(JSON.stringify(ctx.requests.at(-1)?.messages)).toContain('returned');
  });

  expect(JSON.stringify(ctx.requests.at(-1)?.messages)).toContain('Between us');

  const shown = await ctx.readHeard();

  expect(JSON.stringify(shown)).not.toContain('Between us');
});
