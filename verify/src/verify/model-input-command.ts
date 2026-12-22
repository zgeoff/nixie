import type { HttpClient } from '@wringer/http';
import { z } from 'zod';
import { controlRoutes } from './harness/control-routes.ts';
import { postControl } from './post-control.ts';
import { refuseHarnessless } from './refuse-harnessless.ts';

const argsSchema = z.strictObject({ inSystem: z.boolean().optional() });

interface ModelInputContext {
  readonly target: string;
  readonly drivers: { readonly http: HttpClient };
}

export const modelInputCommand = {
  path: ['model', 'input'],
  summary:
    "Read the model's last input, or its system prompt with --in-system; the outcome of an approved call reaches the model in it",
  effect: 'read',
  args: argsSchema,
  data: z.strictObject({ text: z.string() }),
  run: async (args: z.output<typeof argsSchema>, ctx: ModelInputContext) => {
    refuseHarnessless(ctx.target, 'model input');

    const input = await postControl(ctx.drivers.http, controlRoutes.modelInput, {});

    return { text: args.inSystem === true ? input.system : input.text };
  },
} as const;
