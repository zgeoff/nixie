import type { CaptchaSolver, SolveWidget, WidgetSolution } from '@heynixie/connectors/computer';
import type { Clock } from '@zgeoff/std';
import { z } from 'zod';

export interface CapsolverOptions {
  // the service's key, which the composition root reads from the deployment's settings
  readonly key: string;

  // the power to call the service with, and the clock its polling waits on
  readonly fetch: typeof fetch;
  readonly clock: Pick<Clock, 'now' | 'sleep'>;
}

// The CapSolver adapter: it asks the service for a widget's answer and polls for the token until
// the caller's wait runs out. Any refusal of the service counts as no answer, so the connector
// falls back to the challenge line.
export function makeCapsolverSolver(options: CapsolverOptions): CaptchaSolver {
  return {
    solveWidget: async (widget) => {
      try {
        return await solveWidget(options, widget);
      } catch {
        return { kind: 'failed' };
      }
    },
  };
}

// How the service names each family of widget it answers.
const taskTypes = {
  recaptcha_v2: 'ReCaptchaV2TaskProxyLess',
  turnstile: 'AntiTurnstileTaskProxyLess',
} as const;

// how long to wait between asking the service again for one answer
const pollGapMs = 2000;

const createReplySchema = z.object({
  errorId: z.number(),
  errorCode: z.string().optional(),
  taskId: z.string().optional(),
});

const resultReplySchema = z.object({
  errorId: z.number(),
  errorCode: z.string().optional(),
  status: z.enum(['processing', 'ready']).optional(),
  solution: z
    .looseObject({ gRecaptchaResponse: z.string().optional(), token: z.string().optional() })
    .optional(),
});

async function solveWidget(
  options: CapsolverOptions,
  widget: SolveWidget,
): Promise<WidgetSolution> {
  const created = await postJSON(options, 'https://api.capsolver.com/createTask', {
    clientKey: options.key,
    task: {
      type: taskTypes[widget.family],
      websiteURL: widget.pageURL,
      websiteKey: widget.siteKey,
    },
  });

  const createdReply = createReplySchema.parse(created);

  if (createdReply.errorId !== 0) {
    return answerError(createdReply.errorCode);
  }

  const taskId = createdReply.taskId;

  if (taskId === undefined) {
    return { kind: 'failed' };
  }

  const deadlineMs = options.clock.now() + widget.waitMs;

  for (;;) {
    const answered = await postJSON(options, 'https://api.capsolver.com/getTaskResult', {
      clientKey: options.key,
      taskId,
    });

    const reply = resultReplySchema.parse(answered);

    if (reply.errorId !== 0) {
      return answerError(reply.errorCode);
    }

    const token =
      widget.family === 'recaptcha_v2' ? reply.solution?.gRecaptchaResponse : reply.solution?.token;

    // an empty token answers no widget, so it counts as no answer yet
    if (reply.status === 'ready' && token !== undefined && token !== '') {
      return { kind: 'solved', token };
    }

    if (options.clock.now() >= deadlineMs) {
      return { kind: 'timeout' };
    }

    await options.clock.sleep(pollGapMs);
  }
}

// how long one request to the service may take, so a request that hangs counts as failed
const requestTimeoutMs = 15_000;

async function postJSON(
  options: Pick<CapsolverOptions, 'fetch'>,
  url: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  const answer = await options.fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(requestTimeoutMs),
  });

  return answer.json();
}

function answerError(errorCode: string | undefined): WidgetSolution {
  return errorCode === 'ERROR_ZERO_BALANCE' ? { kind: 'balance' } : { kind: 'failed' };
}
