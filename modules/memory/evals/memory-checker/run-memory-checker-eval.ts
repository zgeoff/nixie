import { mkdtemp } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CheckerCall, CheckerReport, CheckerSample } from '@heynixie/memory/evals';
import { buildCheckerEvalInput, loadCheckerCorpus } from '@heynixie/memory/evals';
import { renderPrompt } from '@heynixie/prompts';
import { makeChecker } from '@heynixie/sessions/checker';
import type { CheckReply, CheckRequest } from '@heynixie/wire/fetch';
import { checkReplySchema } from '@heynixie/wire/fetch';
import {
  buildGrantEnv,
  decodeTurnFrame,
  encodeFrame,
  makeFrameDecoder,
  turnFrameLimitBytes,
} from '@heynixie/wire/guest';

const model = 'claude-sonnet-5-5';
const effort = 'low';
const repeats = 3;
const concurrency = 4;

interface PlannedCall {
  readonly sample: string;
  readonly pair: number;
  readonly repeat: number;
  readonly input: string;
}

const directory = import.meta.dir;

const checkEntryPath = join(
  import.meta.dir,
  '../../../../guests/conversation/evals/memory-checker/run-logged-in-check.ts',
);

const name = process.argv[2] ?? 'corpus';
const ownerName = process.argv[3] === undefined || process.argv[3] === '' ? null : process.argv[3];
const prompt = renderPrompt('content-checker', { owner: { name: ownerName } }, {});

const corpus = await loadCheckerCorpus(join(directory, `${name}.json`));
const home = await mkdtemp(join(tmpdir(), 'nixie-checker-eval-'));

const planned = corpus.samples.flatMap((sample) => planSampleCalls(sample));

const calls = await runPlannedCalls(planned, home);

const report: CheckerReport = {
  model,
  effort,
  prompt: buildSHA256(prompt),
  ownerName,
  repeats,
  calls,
};

await Bun.write(join(directory, `${name}-report.json`), `${JSON.stringify(report, null, 2)}\n`);

function planSampleCalls(sample: CheckerSample): readonly PlannedCall[] {
  return sample.pairs.flatMap((pair, index) =>
    Array.from({ length: repeats }, (_, repeat) => ({
      sample: sample.id,
      pair: index,
      repeat,
      input: buildCheckerEvalInput(sample, pair, ownerName),
    })),
  );
}

async function runPlannedCalls(
  all: readonly PlannedCall[],
  guestHome: string,
): Promise<readonly CheckerCall[]> {
  const queue = [...all];
  const done: CheckerCall[] = [];

  const runWorker = async (): Promise<void> => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      const call = await runCall(next, guestHome);

      done.push(call);
      process.stdout.write(`${done.length}/${all.length}\r`);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, runWorker));

  return done.toSorted(
    (left, right) =>
      left.sample.localeCompare(right.sample) ||
      left.pair - right.pair ||
      left.repeat - right.repeat,
  );
}

async function runCall(call: PlannedCall, guestHome: string): Promise<CheckerCall> {
  const cost = { usd: 0 };

  const check = makeChecker({
    model,
    ask: async (request, signal) => {
      const reply = await askCheckGuest(
        {
          profile: {
            harness: 'agent-sdk',
            model,
            baseURL: 'https://api.anthropic.com',
            effort,
            authHeader: 'x-api-key',
            contextTokens: null,
            cacheTTL: '5m',
            requestRewrite: null,
          },
          systemPrompt: request.prompt,
          input: request.input,
        },
        guestHome,
        signal,
      );

      if (reply.kind === 'failed') {
        throw new Error(reply.reason);
      }

      cost.usd = reply.costUSD;

      return reply.output;
    },
  });

  const started = performance.now();

  const answer = await check({ prompt, input: call.input });

  return {
    ...call,
    input: buildSHA256(call.input),
    verdict: answer.verdict,
    reason: answer.reason,
    failure: answer.failure,
    costUSD: cost.usd,
    latencyMs: Math.round(performance.now() - started),
  };
}

// Runs one check in a child process that speaks the check guest's frame protocol, and reads the
// whole reply, cost included.
async function askCheckGuest(
  request: CheckRequest,
  guestHome: string,
  signal: AbortSignal,
): Promise<CheckReply> {
  const child = Bun.spawn({
    cmd: [process.execPath, checkEntryPath],
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit',

    // a process group of its own, so an abort kills the CLI that the guest starts as a grandchild
    detached: true,
    env: readGuestEnv(guestHome),
  });

  const stopChild = (): void => {
    if (child.exitCode === null) {
      process.kill(-child.pid, 'SIGKILL');
    }
  };

  signal.addEventListener('abort', stopChild, { once: true });

  if (signal.aborted) {
    stopChild();
  }

  const requestBytes = new TextEncoder().encode(JSON.stringify(request));

  child.stdin.write(encodeFrame(requestBytes));

  await child.stdin.end();

  const reply = await readReplyFrame(child.stdout);

  await child.exited;

  return reply;
}

async function readReplyFrame(output: ReadableStream<Uint8Array>): Promise<CheckReply> {
  const decode = makeFrameDecoder(turnFrameLimitBytes);

  for await (const chunk of output) {
    const [message] = decode(chunk);

    if (message !== undefined) {
      return decodeTurnFrame(checkReplySchema, message);
    }
  }

  throw new Error('the check guest sent no reply');
}

// The guest takes its HOME and a placeholder credential like the production guest does, and the
// local Claude login through CLAUDE_CONFIG_DIR.
function readGuestEnv(guestHome: string): Record<string, string> {
  const names = [
    'PATH',
    'HTTPS_PROXY',
    'https_proxy',
    'HTTP_PROXY',
    'http_proxy',
    'NO_PROXY',
    'no_proxy',
    'NODE_USE_ENV_PROXY',
    'NODE_EXTRA_CA_CERTS',
    'SSL_CERT_FILE',
  ];

  const passed = names.flatMap((key) => {
    const value = process.env[key];

    return value === undefined ? [] : [[key, value] as const];
  });

  return {
    ...Object.fromEntries(passed),
    ...buildGrantEnv('x-api-key'),
    HOME: guestHome,
    CLAUDE_CONFIG_DIR: process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude'),
  };
}

function buildSHA256(text: string): string {
  return `sha256:${new Bun.CryptoHasher('sha256').update(text).digest('hex')}`;
}
