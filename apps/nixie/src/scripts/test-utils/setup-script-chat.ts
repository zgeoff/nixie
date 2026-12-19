import { expect, onTestFinished } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { startReplayProcess } from '@heynixie/replay-process';
import { waitFor } from '@zgeoff/testing';
import type { PostUpgrade } from './build-post-feature.ts';
import { startScriptHost } from './start-script-host.ts';
import type { ScriptHostPlan } from './start-script-host.ts';

// Covers two actions that the scripts use.
const GARDEN_SKILL = [
  '---',
  'name: garden',
  'description: Times the watering.',
  'covered-tools: [reminders_set, post_letter]',
  '---',
  'Water before nine.',
].join('\n');

// A conversation whose model says what a test tells it to, in an app that can restart as a newer nixie.
export async function setupScriptChat(options: Pick<ScriptHostPlan, 'hasOnlyScripts'> = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-script-'));
  const asked: string[] = [];
  const scripted = buildScriptedProvider();
  const replaying = startReplayProcess();

  const start = (upgrade?: PostUpgrade) =>
    startScriptHost({
      ...options,
      ...(upgrade === undefined ? {} : { upgrade }),
      dataPath: join(folder, 'nixie.db'),
      serviceURL: 'http://post.test',
      provider: scripted.provider,
      replay: replaying.replay,
      fetch: (url, init) => {
        asked.push(`${url.pathname} ${typeof init.body === 'string' ? init.body : ''}`.trim());

        return url.pathname === '/telegrams'
          ? Promise.reject(new Error('the line went dead'))
          : Promise.resolve(new Response('sent'));
      },
    });

  const running = { nixie: await start() };

  onTestFinished(async () => {
    await running.nixie.stop();
    await replaying.stop();

    rmSync(folder, { recursive: true, force: true });
  });

  const readLast = async () => {
    const heard = await running.nixie.readHeard();

    return (heard.at(-1) ?? '').replaceAll('\\', '');
  };

  return {
    nixie: () => running.nixie,
    writeGardenSkill: () =>
      running.nixie.owner.act('skills.write', {
        name: 'garden',
        files: [{ path: 'SKILL.md', text: GARDEN_SKILL }],
      }),
    asked,
    requests: scripted.requests,
    readLast,

    // The model makes one use of a tool, then says ok to whatever comes.
    useTool: async (name: string, input: Record<string, string>) => {
      scripted.push({ calls: [{ name, input }] }, { text: 'ok' });

      const before = scripted.requests.length;

      await running.nixie.post('Go.');

      await waitFor(() => {
        expect(scripted.requests.length).toBeGreaterThan(before + 1);
      });

      const last = scripted.requests.at(-1)?.messages.at(-1);

      return last?.role === 'result' ? last.text.replaceAll('\\', '') : '';
    },

    // A late end comes as a message, which the model answers.
    expectLate: async (words: string) => {
      scripted.push({ text: 'ok' }, { text: 'ok' });

      await waitFor(async () => {
        const last = await readLast();

        expect(last).toContain(words);
      });

      return readLast();
    },
    waitForQuestions: async (count: number) => {
      await waitFor(async () => {
        const questions = await running.nixie.readQuestions();

        expect(questions).toHaveLength(count);
      });
    },
    restart: async (upgrade?: PostUpgrade) => {
      await running.nixie.stop();

      running.nixie = await start(upgrade);
    },
  };
}
