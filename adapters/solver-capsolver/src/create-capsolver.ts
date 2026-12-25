import type { FeatureNetwork } from '@heynixie/kernel';
import { isOneOf } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import { z } from 'zod';

export interface CapsolverOptions {
  // Reads the service's key, at each challenge, so a new one in its file counts at once.
  readonly readKey: () => Promise<string>;
  readonly clock: Pick<Clock, 'now' | 'sleep'>;

  // Hears why the service gave no answer, so the operator can put it right.
  readonly onFailure: (reason: string) => void;
}

interface SolverContext {
  readonly network: Pick<FeatureNetwork, 'fetch'>;
  readonly signal: AbortSignal;
}

interface Widget {
  readonly family: string;
  readonly siteKey: string;

  // of the page, never its whole address
  readonly origin: string;
}

type Solution =
  | { readonly kind: 'solved'; readonly token: string }
  | { readonly kind: 'balance' | 'failed' | 'timeout' | 'unsupported' };

export interface Capsolver {
  readonly host: string;
  readonly solve: (widget: Widget, context: SolverContext) => Promise<Solution>;
}

// The service's one site.
export const CAPSOLVER_HOST = 'api.capsolver.com';
const FAMILIES = ['recaptcha_v2', 'turnstile'] as const;
const ANSWER_LIMIT_MS = 60_000;
const NO_ANSWER_IN_TIME = 'the service had no answer in time';

// Asks the service for a widget's answer, and asks again until it has one or a minute is over.
// Whatever goes wrong there is no answer, so a person then has to look.
export function createCapsolver(options: CapsolverOptions): Capsolver {
  return {
    host: CAPSOLVER_HOST,
    solve: async (challenge, context) => {
      if (!isOneOf(challenge.family, FAMILIES)) {
        return { kind: 'unsupported' };
      }

      // Ends a request that is still open when the minute is over.
      const limit = AbortSignal.timeout(ANSWER_LIMIT_MS);

      const limited = {
        network: context.network,
        signal: AbortSignal.any([context.signal, limit]),
      };

      try {
        const answer = await runTask(options, { ...challenge, family: challenge.family }, limited);

        if (answer.kind === 'solved') {
          return answer;
        }

        options.onFailure(answer.reason);

        return { kind: answer.kind };
      } catch (error) {
        // The caller ends the act itself when its own time is up.
        context.signal.throwIfAborted();

        if (limit.aborted) {
          options.onFailure(NO_ANSWER_IN_TIME);

          return { kind: 'timeout' };
        }

        const reason = error instanceof Error ? error.message : String(error);

        options.onFailure(reason);

        return { kind: 'failed' };
      }
    },
  };
}

interface Task extends Widget {
  readonly family: (typeof FAMILIES)[number];
}

const createdSchema = z.object({
  errorId: z.number(),
  errorCode: z.string().optional(),
  taskId: z.string().optional(),
});

const resultSchema = z.object({
  errorId: z.number(),
  errorCode: z.string().optional(),
  status: z.enum(['idle', 'processing', 'ready']).optional(),
  solution: z
    .object({ gRecaptchaResponse: z.string().optional(), token: z.string().optional() })
    .optional(),
});

type TaskAnswer =
  | { readonly kind: 'solved'; readonly token: string }
  | { readonly kind: 'balance' | 'failed' | 'timeout'; readonly reason: string };

const POLL_GAP_MS = 2000;

// How the service names each kind of widget that it answers.
const TASK_TYPES = {
  recaptcha_v2: 'ReCaptchaV2TaskProxyLess',
  turnstile: 'AntiTurnstileTaskProxyLess',
} as const;

async function runTask(
  options: CapsolverOptions,
  task: Task,
  context: SolverContext,
): Promise<TaskAnswer> {
  const deadlineMs = options.clock.now() + ANSWER_LIMIT_MS;

  const clientKey = await options.readKey();

  const reply = await sendJSON(context, 'createTask', {
    clientKey,
    task: { type: TASK_TYPES[task.family], websiteURL: task.origin, websiteKey: task.siteKey },
  });

  const created = createdSchema.parse(reply);

  if (created.errorId !== 0 || created.taskId === undefined) {
    return toRefused(created.errorCode ?? 'the service made no task');
  }

  while (options.clock.now() < deadlineMs) {
    const answered = await sendJSON(context, 'getTaskResult', {
      clientKey,
      taskId: created.taskId,
    });

    const result = resultSchema.parse(answered);

    if (result.errorId !== 0) {
      return toRefused(result.errorCode ?? 'the service gave up on the task');
    }

    const token =
      task.family === 'recaptcha_v2' ? result.solution?.gRecaptchaResponse : result.solution?.token;

    // An empty token answers no widget.
    if (result.status === 'ready' && token !== undefined && token !== '') {
      return { kind: 'solved', token };
    }

    await options.clock.sleep(POLL_GAP_MS, context.signal);
  }

  return { kind: 'timeout', reason: NO_ANSWER_IN_TIME };
}

// A request that hangs is no answer either.
const REQUEST_LIMIT_MS = 15_000;

async function sendJSON(context: SolverContext, call: string, body: unknown): Promise<unknown> {
  const response = await context.network.fetch(`https://${CAPSOLVER_HOST}/${call}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.any([context.signal, AbortSignal.timeout(REQUEST_LIMIT_MS)]),
  });

  return response.json();
}

function toRefused(reason: string): TaskAnswer {
  return { kind: reason === 'ERROR_ZERO_BALANCE' ? 'balance' : 'failed', reason };
}
