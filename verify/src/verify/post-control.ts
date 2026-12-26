import { WringerError } from '@wringer/core';
import type { HttpClient, HttpResponse } from '@wringer/http';
import { z } from 'zod';
import type { ControlRoute } from './harness/control-routes.ts';

const errorSchema = z.object({ error: z.string() });

const restartHint =
  'Run `bun verify up --restart` on `local`, or `bun verify attach --restart` on `preview`.';

// Calls the program that runs nixie for a check. No error of this names an address, because a
// preview's is private and a verdict's warning goes on the public pull request.
export async function postControl<Input extends z.ZodType, Output extends z.ZodType>(
  client: HttpClient,
  route: ControlRoute<Input, Output>,
  input: z.input<Input>,
): Promise<z.output<Output>> {
  const response = await sendControl(client, route.path, input);

  if (response.status === 200) {
    const answer = route.output.safeParse(response.json);

    if (answer.success) {
      return answer.data;
    }
  }

  const refusal = errorSchema.safeParse(response.json);

  if (refusal.success) {
    throw new WringerError('check-failed', { message: refusal.data.error });
  }

  throw new WringerError('environment', {
    message: `nothing that runs nixie for a check answered ${route.path}: the status was ${String(response.status)}`,
    hint: restartHint,
  });
}

async function sendControl(
  client: HttpClient,
  path: string,
  input: unknown,
): Promise<HttpResponse> {
  try {
    return await client.request({ method: 'POST', path, json: input });
  } catch (error) {
    const code = error instanceof WringerError ? error.code : 'environment';

    // the driver names the address in these two alone
    if (code !== 'environment' && code !== 'timeout') {
      throw error;
    }

    throw new WringerError(code, {
      message: `nixie's checks got no answer from ${path}`,
      hint: restartHint,
    });
  }
}
