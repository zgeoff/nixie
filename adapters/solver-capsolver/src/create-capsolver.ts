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

export interface Capsolver {
  readonly host: string;

  // Null when the service has no answer.
  readonly solve: (widget: Widget, context: SolverContext) => Promise<string | null>;
}

// The service's one site.
export const CAPSOLVER_HOST = 'api.capsolver.com';
const FAMILIES = ['recaptcha_v2', 'turnstile'] as const;

// Asks the service for a widget's answer, and asks again until it has one. Whatever goes wrong there
// is no answer, so a person then has to look.
export function createCapsolver(options: CapsolverOptions): Capsolver {
  return {
    host: CAPSOLVER_HOST,
    solve: async (challenge, context) => {
      if (!isOneOf(challenge.family, FAMILIES)) {
        return null;
      }

      try {
        return await runTask(options, { ...challenge, family: challenge.family }, context);
      } catch (error) {
        // The caller ends the act itself when its own time is up.
        context.signal.throwIfAborted();

        const reason = error instanceof Error ? error.message : String(error);

        options.onFailure(reason);

        return null;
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

// The act that waits for the answer has a minute in all, and still has to press on after it.
const ANSWER_LIMIT_MS = 35_000;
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
): Promise<string> {
  const deadlineMs = options.clock.now() + ANSWER_LIMIT_MS;

  const clientKey = await options.readKey();

  const reply = await sendJSON(context, 'createTask', {
    clientKey,
    task: { type: TASK_TYPES[task.family], websiteURL: task.origin, websiteKey: task.siteKey },
  });

  const created = createdSchema.parse(reply);

  if (created.errorId !== 0 || created.taskId === undefined) {
    throw new Error(created.errorCode ?? 'the service made no task');
  }

  while (options.clock.now() < deadlineMs) {
    const answered = await sendJSON(context, 'getTaskResult', {
      clientKey,
      taskId: created.taskId,
    });

    const result = resultSchema.parse(answered);

    if (result.errorId !== 0) {
      throw new Error(result.errorCode ?? 'the service gave up on the task');
    }

    const token =
      task.family === 'recaptcha_v2' ? result.solution?.gRecaptchaResponse : result.solution?.token;

    // An empty token answers no widget.
    if (result.status === 'ready' && token !== undefined && token !== '') {
      return token;
    }

    await options.clock.sleep(POLL_GAP_MS, context.signal);
  }

  throw new Error('the service had no answer in time');
}

// A request that hangs is no answer either.
const REQUEST_LIMIT_MS = 10_000;

async function sendJSON(context: SolverContext, call: string, body: unknown): Promise<unknown> {
  const response = await context.network.fetch(`https://${CAPSOLVER_HOST}/${call}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.any([context.signal, AbortSignal.timeout(REQUEST_LIMIT_MS)]),
  });

  return response.json();
}
