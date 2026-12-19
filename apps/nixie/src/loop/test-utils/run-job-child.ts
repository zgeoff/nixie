// The heavy test runs this as nixie's process, on a clock that is the given number of hours ahead. It
// schedules the job when it finds none, waits until the job has ended the given number of runs, prints
// what the model and the transcript hold, and then stays up until the test kills it.
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildDeploymentModel } from '../../start/build-deployment-model.ts';
import { startNixieHost } from '../../start/start-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';

const CHECK_MS = 20;
const HOUR_MS = 3_600_000;
const [dataPath = '', rootKeyPath = '', hours = '0', runs = '0'] = process.argv.slice(2);

const replies: ScriptedReply[] = Array.from({ length: 8 }, () => ({
  text: `Counted at hour ${hours}.`,
}));

const scripted = buildScriptedProvider(replies);

const clock = {
  now: () => systemClock.now() + Number(hours) * HOUR_MS,
  sleep: systemClock.sleep,
};

const started = await startNixieHost(
  { dataPath, rootKeyPath, zone: 'UTC' },
  {
    clock,
    ids: systemIDs,
    onCommitHookError: (error: unknown) => {
      throw error;
    },
    model: {
      ...buildDeploymentModel({
        profile: {
          api: 'anthropic-messages',
          model: 'orchard-large',
          baseURL: 'https://models.orchard.test/v1',
          credential: { kind: 'api_key' },
          effort: 'medium',
          cacheLifetime: 'short',
        },
        contextWindow: 200_000,
      }),
      makeProvider: () => scripted.provider,
    },
  },
);

invariant(started.kind === 'started', `start refused: ${JSON.stringify(started)}`);

const you = started.nixie.you;

async function readJobs() {
  const listed = await you.act('tasks.jobs', {});

  invariant(listed.kind === 'done', 'the jobs read');

  return listed.value.jobs;
}

const known = await readJobs();

if (known.length === 0) {
  await you.act('tasks.schedule', {
    name: 'Count beans',
    brief: 'Count them.',
    tools: ['time_now'],
    schedule: { repeat: { frequency: 'hourly' } },
  });
}

const [job] = await readJobs();

async function readKept() {
  const read = await you.act('agent.transcript', { threadID: `tasks/${job?.taskID ?? ''}` });

  invariant(read.kind === 'done', 'the transcript read');

  return read.value;
}

let kept = await readKept();

while (kept.filter((entry) => entry.kind === 'turn-ended').length < Number(runs)) {
  await Bun.sleep(CHECK_MS);

  kept = await readKept();
}

console.log(
  JSON.stringify({
    requests: scripted.requests
      .filter((request) => request.system.includes('Count beans'))
      .map((request) => JSON.stringify(request.messages)),
    starts: kept.filter((entry) => entry.kind === 'cleared').length,
    kept: JSON.stringify(kept),
  }),
);
