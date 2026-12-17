// The heavy test runs this as nixie's process, in the mode it names. Each act mode holds until the
// test kills it mid-request or mid-tool; each resume mode starts on the same file, waits for the
// turns to end, and prints what it read.
import type { ModelRequest } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/model-loop/test-utils';
import type { ScriptedReply } from '@heynixie/model-loop/test-utils';
import { PROBE_TOOL_NAME, startCallHost } from './start-call-host.ts';
import type { TaskState } from './start-call-host.ts';

const settleCheckMs = 20;

// About 20 s, well inside the heavy lane's limit, so a turn that never ends fails with its state.
const settleChecks = 1000;
const [mode = '', dataPath = '', serviceURL = ''] = process.argv.slice(2);
const taskName = 'Compare kettles';

const scripts: Record<string, readonly ScriptedReply[]> = {
  act: [{ calls: [{ name: PROBE_TOOL_NAME, input: { word: 'north' } }] }],
  resume: [{ text: 'I could not tell whether the probe ran.' }],
  'task-act': [
    {
      text: 'Never sent.',
      gate: new Promise<void>(() => {}),
      when: (request) => {
        if (isTaskRequest(request)) {
          console.log('held');
        }

        return isTaskRequest(request);
      },
    },
  ],
  'task-commit-act': [{ text: 'The Wren kettle is the quietest.', when: isTaskRequest }],
  'task-resume': [
    { text: 'The Wren kettle is the quietest.', when: isTaskRequest },
    { text: 'Your kettle comparison is in.', when: (request) => !isTaskRequest(request) },
  ],
};

const scripted = buildScriptedProvider(scripts[mode] ?? []);

const started = await startCallHost({
  dataPath,
  serviceURL,
  provider: scripted.provider,
  fetch,
});

function isTaskRequest(request: ModelRequest): boolean {
  return request.system.includes(taskName);
}

function hasEnded(entries: TaskState['task']): boolean {
  return entries.some((entry) => entry.kind === 'turn-ended');
}

if (mode === 'act') {
  await started.post('Probe north for me.');

  await new Promise(() => {});
}

if (mode === 'resume') {
  let state = await started.readState();

  let checks = 0;

  while (!state.entries.some((entry) => entry.kind === 'turn-ended')) {
    checks += 1;

    if (checks > settleChecks) {
      throw new Error(
        `the turn did not end after ${settleChecks} checks: ${JSON.stringify(state)}`,
      );
    }

    await Bun.sleep(settleCheckMs);

    state = await started.readState();
  }

  await started.stop();

  console.log(JSON.stringify({ ...state, requests: scripted.requests }));
}

if (mode === 'task-act' || mode === 'task-commit-act') {
  await started.startTask(taskName, 'Compare three kettles and report the quietest.');

  await new Promise(() => {});
}

if (mode === 'task-resume') {
  let state = await started.readTaskState();

  let checks = 0;

  while (!hasEnded(state.task) || !hasEnded(state.conversation)) {
    checks += 1;

    if (checks > settleChecks) {
      throw new Error(
        `the turns did not end after ${settleChecks} checks: ${JSON.stringify(state)}`,
      );
    }

    await Bun.sleep(settleCheckMs);

    state = await started.readTaskState();
  }

  await started.host.stop();

  console.log(
    JSON.stringify({
      ...state,
      requests: scripted.requests.map((request) =>
        isTaskRequest(request) ? 'task' : 'conversation',
      ),
    }),
  );
}
