// The heavy test runs this as nixie's process. It takes a list of steps, prints one line for each step
// that has something to say, and dies where a step says so.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ModelRequest } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { Clock } from '@heynixie/kernel';
import { startReplayProcess } from '@heynixie/replay-process';
import { systemClock, toTagged } from '@zgeoff/std';
import { startScriptHost } from './start-script-host.ts';

const [folder = '', serviceURL = '', ...steps] = process.argv.slice(2);
const notePath = join(folder, 'note.txt');
const scripted = buildScriptedProvider();

// A faster clock makes a wait of nixie's own, such as before a retry, pass in the test's limit. It runs
// on from the real time, so a later process never sets the clock back.
const speed = Number(process.env['NIXIE_SPEED'] ?? '1');
const startMs = systemClock.now();

const clock: Clock = {
  now: () => Math.round(startMs + (systemClock.now() - startMs) * speed),
  sleep: (durationMs, signal) => systemClock.sleep(durationMs / speed, signal),
};

const replaying = startReplayProcess();

const nixie = await startScriptHost({
  dataPath: join(folder, 'nixie.db'),
  serviceURL,
  provider: scripted.provider,
  replay: replaying.replay,
  clock,
  fetch,
});

scripted.push(...Array.from({ length: 30 }, () => ({ text: 'ok', when: hasNoNewScript })));

// The model asks for the script once, right after the user's message.
function hasNoNewScript(request: ModelRequest): boolean {
  const last = request.messages.at(-1);

  return !(last?.role === 'user' && last.text.includes('Run it.'));
}

async function readHasHeard(words: RegExp): Promise<boolean> {
  const heard = await nixie.readHeard();

  return heard.some((text) => words.test(text));
}

async function waitUntil(check: () => Promise<boolean>): Promise<void> {
  for (let checks = 0; checks < 120; checks += 1) {
    const isThere = await check();

    if (isThere) {
      return;
    }

    await Bun.sleep(60);
  }

  const heard = await nixie.readHeard();

  throw new Error(`nothing came: ${JSON.stringify(heard)}`);
}

function readNoteID(): NoteID {
  return toTagged<NoteID>(readFileSync(notePath, 'utf8'));
}

type NoteID = Parameters<typeof nixie.owner.act<'notebook.forget'>>[1]['noteID'];

for (const step of steps) {
  if (step === 'note') {
    const written = await nixie.owner.act('notebook.write', { title: 'Beans', body: 'Dry.' });

    if (written.kind !== 'done') {
      throw new Error(`the note ended ${JSON.stringify(written)}`);
    }

    writeFileSync(notePath, written.value.noteID);
  } else if (step === 'edit') {
    await nixie.owner.act('notebook.edit', { noteID: readNoteID(), version: 1, body: 'Soaked.' });
  } else if (step === 'forget') {
    await nixie.owner.act('notebook.forget', { noteID: readNoteID(), version: 1 });
  } else if (step === 'run') {
    const code = readFileSync(join(folder, 'script.ts'), 'utf8').replaceAll('NOTE', readNoteID());

    scripted.push({
      calls: [{ name: 'scripts_run', input: { code } }],
      when: (request) => !hasNoNewScript(request),
    });

    await nixie.post('Run it.');
  } else if (step === 'asked') {
    await waitUntil(async () => {
      const questions = await nixie.readQuestions();

      return questions.length > 0;
    });
  } else if (step === 'told') {
    await waitUntil(() => readHasHeard(/waits/u));
  } else if (step === 'approve') {
    await nixie.answer('approve');
  } else if (step === 'ended') {
    await waitUntil(() => readHasHeard(/returned|threw|stopped/u));
  } else if (step === 'say') {
    console.log('here');
  } else if (step === 'hold') {
    await new Promise(() => {});
  } else if (step === 'die') {
    process.kill(process.pid, 'SIGKILL');
  } else if (step === 'report') {
    const heard = await nixie.readHeard();
    const reminders = await nixie.readReminders();

    console.log(`report ${JSON.stringify({ heard, reminders })}`);
  }
}

// It leaves without stopping nixie, so every later process starts from what a crash would leave.
process.exit(0);
