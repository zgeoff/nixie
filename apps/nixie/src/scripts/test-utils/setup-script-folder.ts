import { expect, onTestFinished } from 'bun:test';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const REPORT = z.object({ heard: z.array(z.string()), reminders: z.json() });

// Reads, decides, acts inside nixie, asks, and goes on.
export const BEAN_SCRIPT = `
  const { note } = await nixie.notebook.read({ noteID: 'NOTE' });
  const chance = Math.random();
  const text = note.body === 'Dry.' ? 'Water the beans' : 'Leave the beans';
  const set = await nixie.reminders.set({ text: text + ' ' + chance, dueAtMs: Date.now() + 3_600_000 });
  const reply = await nixie.post.letter({ to: 'robin@garden.test', text: text });
  const left = await nixie.reminders.list({});
  return { text, chance, reply, sameReminder: JSON.stringify(left).includes(set.reminderID) };
`;

// A folder to copy from, when the test starts where another process left off.
export function setupScriptFolder(script: string, from: string | null = null) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-script-'));

  writeFileSync(join(folder, 'script.ts'), script);

  if (from !== null) {
    cpSync(from, folder, { recursive: true });
  }

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // Answers a key it has seen without sending again, as such a service does.
  const letters = new Map<string, string>();

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      const letter = await request.text();

      letters.set(request.headers.get('idempotency-key') ?? '', letter);

      return new Response('sent');
    },
  });

  onTestFinished(() => server.stop(true));

  const spawn = (steps: readonly string[], killedKind: string | null, speed = 1) => {
    const preload =
      killedKind === null
        ? []
        : [
            '--preload',
            join(import.meta.dir, '../../loop/test-utils/kill-before-commit-preload.ts'),
          ];

    const child = Bun.spawn(
      [
        'bun',
        ...preload,
        join(import.meta.dir, 'run-script-child.ts'),
        folder,
        server.url.href,
        ...steps,
      ],
      {
        stdout: 'pipe',
        stderr: 'inherit',
        env: {
          ...Bun.env,
          NIXIE_KILL_MARK: join(folder, 'mark.json'),
          NIXIE_KILL_KIND: killedKind ?? '',
          NIXIE_SPEED: String(speed),
        },
      },
    );

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    return child;
  };

  return {
    readLetters: () => [...letters.values()],

    // Runs nixie until a step or a commit of the kind kills it.
    runUntilDead: async (steps: readonly string[], killedKind: string | null = null) => {
      const child = spawn(steps, killedKind);

      await child.exited;

      expect(child.signalCode).toBe('SIGKILL');
    },

    // Runs nixie, and kills it from outside once it says it is there.
    runThenKill: async (steps: readonly string[]) => {
      const child = spawn([...steps, 'say', 'hold'], null);

      await child.stdout.getReader().read();

      child.kill('SIGKILL');

      await child.exited;
    },
    run: async (steps: readonly string[], speed = 1) => {
      const printed = await new Response(spawn([...steps, 'report'], null, speed).stdout).text();

      const json: unknown = JSON.parse(printed.slice(printed.indexOf('report ') + 7));

      return REPORT.parse(json);
    },
  };
}

export function readReturned(heard: readonly string[]) {
  const last = heard.findLast((text) => text.includes('returned'));

  return last?.replaceAll('\\', '') ?? `nothing returned: ${JSON.stringify(heard)}`;
}

// A nixie that was killed while its script waited for an approval, with the note changed since.
export const WAITING_FOLDER = await writeWaitingFolder();

async function writeWaitingFolder(): Promise<string> {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-script-waiting-'));

  process.on('exit', () => {
    rmSync(folder, { recursive: true, force: true });
  });

  writeFileSync(join(folder, 'script.ts'), BEAN_SCRIPT);

  const steps = ['note', 'run', 'asked', 'told', 'edit', 'die'];

  // Nothing is sent before the approval, so no service has to answer.
  const child = Bun.spawn(
    ['bun', join(import.meta.dir, 'run-script-child.ts'), folder, 'http://post.test', ...steps],
    { stdout: 'inherit', stderr: 'inherit' },
  );

  await child.exited;

  return folder;
}
