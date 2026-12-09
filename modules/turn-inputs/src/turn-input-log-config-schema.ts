import { buildDurationSchema } from '@heynixie/clock';
import { z } from 'zod';

const turnInputRoles = ['conversation', 'task', 'call'] as const;

export type TurnInputRole = (typeof turnInputRoles)[number];

export interface TurnInputSource {
  readonly baseURL: string;
  readonly directory: string;
}

export interface TurnInputLogConfig {
  readonly default: 'off' | 'always';
  readonly maxWindowMs: number;
  readonly closeWaitMs: number;
  readonly roles: readonly TurnInputRole[];
  readonly retention: { readonly days: 3 | 7 | 30; readonly bytes: number };
  readonly sources: Readonly<Record<string, TurnInputSource>>;
}

const refusedRoles = {
  checker: 'the checker sends no turn frame, so the log cannot capture it',
  worker: 'nixie has no workers, and a started task does their job, so remove this role',
} as const;

// One enum, not a union of the kept and the refused roles: the config loader prints only each
// top-level issue, and a union would hide the refusal's sentence behind "Invalid input". The
// published JSON schema lists only the kept roles, so an editor refuses a refused role too.
const roleSchema = z
  .enum([...turnInputRoles, 'checker', 'worker'])
  .meta({ enum: [...turnInputRoles] })
  .transform((role, issues): TurnInputRole => {
    if (role === 'checker' || role === 'worker') {
      issues.addIssue({ code: 'custom', message: refusedRoles[role] });

      return z.NEVER;
    }

    return role;
  });

const sourceSchema = z.strictObject({
  base_url: z.url({ protocol: /^https?$/u }),

  dir: z.string().refine((path) => path.startsWith('/'), { message: 'an absolute path' }),
});

const retentionSchema = z.strictObject({
  days: z.union([z.literal(3), z.literal(7), z.literal(30)]).default(7),
  bytes: z.int().positive().default(2_147_483_648),
});

export const turnInputLogConfigSchema = z
  .strictObject({
    default: z.enum(['off', 'always']).default('always'),
    max_window: buildDurationSchema('24h'),
    close_wait: buildDurationSchema('5s'),
    roles: z.array(roleSchema).default(['conversation', 'task']),
    retention: retentionSchema.default({ days: 7, bytes: 2_147_483_648 }),
    sources: z.record(z.string().min(1), sourceSchema).default({}),
  })
  .transform((config): TurnInputLogConfig => ({
    default: config.default,
    maxWindowMs: config.max_window,
    closeWaitMs: config.close_wait,
    roles: config.roles,
    retention: config.retention,
    sources: buildSources(config.sources),
  }));

function buildSources(
  sources: Readonly<Record<string, z.infer<typeof sourceSchema>>>,
): Record<string, TurnInputSource> {
  const entries = Object.entries(sources);

  return Object.fromEntries(
    entries.map(([name, source]) => [name, { baseURL: source.base_url, directory: source.dir }]),
  );
}
