// The heavy test runs this as nixie's process: a one-off waits for a trigger, which fires as the
// process starts. It kills itself at the named moment. resume goes on over the same file, and prints
// what the chore did.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import type { Clock } from '@heynixie/kernel';
import { startInstalledHost } from '@heynixie/kernel/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { threads } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { systemIDs } from '../../start/system-ids.ts';
import { createChoresFeature } from './create-chores-feature.ts';
import { createLettersSource } from './create-letters-source.ts';
import { createTimeSource } from './create-time-source.ts';

const [moment = '', dataPath = '', source = ''] = process.argv.slice(2);
const isFirst = !existsSync(dataPath);
const clockPath = `${dataPath}.clock`;

if (isFirst) {
  writeFileSync(clockPath, String(systemClock.now()));
}

// nixie starts 300 ms before nine, so a daily time comes round at once.
const beganMs = Number(readFileSync(clockPath, 'utf8'));
const nineMs = Date.UTC(2031, 1, 3, 9);

const clock: Clock = {
  now: () => nineMs - 300 + (systemClock.now() - beganMs),
  sleep: (durationMs, signal) => systemClock.sleep(durationMs, signal),
};

function kill(at: string): void {
  if (moment === at) {
    process.kill(process.pid, 'SIGKILL');
  }
}

const heard: (readonly string[])[] = [];

// The letter is sent once the chore waits for it.
const host = { hasLetter: !isFirst };

const chores = createChoresFeature((words) => {
  // Its thread is kept, and nothing the thread did is.
  kill('before-the-work');

  heard.push(words);

  return Promise.resolve('over');
});

const opened = await openSqliteStore(dataPath, { onCommitHookError: console.error });

invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

const started = await startInstalledHost(opened.store, {
  keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 7)),
  clock,
  ids: systemIDs,
  roles: { you: 'you', assistant: 'the assistant' },
  importedActors: [{ role: 'assistant', id: 'assistant', label: 'the assistant' }],
  mode: isFirst ? 'install' : 'start',
  features: [
    chores.feature,
    createLettersSource({
      pollMs: 50,
      readLetters: () =>
        source === 'letters' && host.hasLetter ? [{ sender: 'robin', subject: 'beans' }] : [],
      at: (where) => {
        kill(where);
      },
    }),
    createTimeSource({
      beforeCommit: () => {
        kill('in-the-commit');
      },
    }),
  ],
  services: [
    threads({
      actorID: 'assistant',
      userID: 'you',
      operationsFor: () => ['chores.list'],
      exchange: { limit: 4, tells: 'home' },
      mayWait: () => true,
    }),
    timers(),
  ],
});

invariant(started.kind === 'started', `nixie did not start: ${JSON.stringify(started)}`);

const actor = started.host.actors.get('you');

invariant(actor !== undefined, 'the installation has a you');

const you = started.host.capability(actor, ['chores.create', 'chores.list']);

if (isFirst) {
  const made = await you.act('chores.create', {
    name: 'Work',
    brief: 'Do it.',
    when:
      source === 'letters'
        ? { on: 'letters.arrived', match: {} }
        : {
            on: 'time.repeats',
            match: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
          },
  });

  invariant(made.kind === 'done', 'nothing was created');

  host.hasLetter = true;
}

async function readChore() {
  const listed = await you.act('chores.list', {});

  invariant(listed.kind === 'done', 'the chores were not listed');

  return listed.value[0];
}

const deadlineMs = systemClock.now() + 3500;

let chore = await readChore();

while (systemClock.now() < deadlineMs && (chore?.runs === 0 || chore?.running !== 0)) {
  await Bun.sleep(20);

  chore = await readChore();
}

// Long enough for a second run to show, if one were coming.
await Bun.sleep(300);

chore = await readChore();

console.log(JSON.stringify({ runs: chore?.runs, running: chore?.running, heard }));

await started.host.stop();
