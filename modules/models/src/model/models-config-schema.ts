import { z } from 'zod';
import { loopProfileSchema } from '../loop/loop-profile-schema';
import type { ModelsConfig, SelectableModel } from '../types';

const profileIDSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/u, 'a profile ID is a lowercase slug');

// A config written for a release with workers still sets these keys. The load refuses each one with
// a sentence, where a strict schema would drop an unknown key with only a warning.
const workerKeySchema = z
  .never({ error: 'nixie has no workers, and a started task does their job, so remove this key' })
  .optional();

const rolesSchema = z.strictObject({
  conversation: profileIDSchema.optional(),
  task: profileIDSchema.optional(),
  activity: profileIDSchema.optional(),
  worker: workerKeySchema,
  call: z
    .never({
      error:
        'Calls use the speech provider and close on the conversation profile. Remove models.roles.call.',
    })
    .optional(),
});

const selectableSchema = z.strictObject({
  profile: profileIDSchema,
  description: z.string().trim().min(1).max(200),
  ask: z.boolean().optional(),
});

const turnsSchema = z.int().positive();
const dollarsSchema = z.number().positive();

// A task run has no limit on a meter that neither the config nor the start sets, so no key here has
// a default.
const taskRunSchema = z
  .strictObject({
    default: z
      .strictObject({ turns: turnsSchema.optional(), dollars: dollarsSchema.optional() })
      .default({}),
    max: z
      .strictObject({ turns: turnsSchema.optional(), dollars: dollarsSchema.optional() })
      .default({}),
  })
  .superRefine((limits, issues) => {
    for (const key of ['turns', 'dollars'] as const) {
      const value = limits.default[key];
      const max = limits.max[key];

      if (value !== undefined && max !== undefined && value > max) {
        issues.addIssue({
          code: 'custom',
          path: ['default', key],
          message: `the default task run limit of ${String(value)} ${key} is above its max of ${String(max)}`,
        });
      }
    }
  });

const daySchema = z
  .strictObject({
    turns: turnsSchema.default(1000),
    turnCap: turnsSchema.optional(),
  })
  .transform((day) => ({ ...day, turnCap: day.turnCap ?? day.turns * 2 }))
  .superRefine((day, issues) => {
    if (day.turnCap < day.turns) {
      issues.addIssue({
        code: 'custom',
        path: ['turnCap'],
        message: `the day's turn cap of ${String(day.turnCap)} is below its limit of ${String(day.turns)} turns`,
      });
    }
  });

const monthSchema = z.strictObject({
  turns: turnsSchema.default(20_000),
});

const limitsSchema = z.strictObject({
  taskRun: taskRunSchema.default(taskRunSchema.parse({})),
  workerRun: workerKeySchema,
  day: daySchema.default(daySchema.parse({})),
  month: monthSchema.default(monthSchema.parse({})),

  // how many requests in a row of one conversation turn may end with no answer before the turn
  // waits for the owner
  unansweredRequests: z.int().positive().default(3),

  // how many model requests one turn of a task may make, so a model that loops on tool calls stops
  modelCallsPerTurn: z.int().positive().default(100),
});

export const modelsConfigSchema = z
  .strictObject({
    profiles: z.record(profileIDSchema, loopProfileSchema),
    roles: rolesSchema,
    selectable: z.record(profileIDSchema, selectableSchema).default({}),
    limits: limitsSchema.default(limitsSchema.parse({})),
  })
  .superRefine((config, issues) => {
    if (config.roles.conversation === undefined) {
      issues.addIssue({
        code: 'custom',
        path: ['roles', 'conversation'],
        message: 'the conversation role is unset, and nixie needs it to start',
      });
    }

    for (const [role, profileID] of Object.entries(config.roles)) {
      if (profileID !== undefined && !Object.hasOwn(config.profiles, profileID)) {
        issues.addIssue({
          code: 'custom',
          path: ['roles', role],
          message: `the ${role} role names the profile ${profileID}, which is not defined`,
        });
      }
    }

    for (const [name, entry] of Object.entries(config.selectable)) {
      const profile = config.profiles[entry.profile];

      if (profile === undefined) {
        issues.addIssue({
          code: 'custom',
          path: ['selectable', name, 'profile'],
          message: `the selectable model ${name} names the profile ${entry.profile}, which is not defined`,
        });
      }
    }
  })
  .transform((config): ModelsConfig => ({
    profiles: Object.fromEntries(
      Object.entries(config.profiles).map(([id, profile]) => [id, { id, ...profile }]),
    ),
    roles: {
      ...Object.fromEntries(
        Object.entries(config.roles).filter(([, profileID]) => profileID !== undefined),
      ),
      conversation: config.roles.conversation ?? '',
    },
    selectable: Object.entries(config.selectable).map(([name, entry]): SelectableModel => ({
      name,
      profile: entry.profile,
      description: entry.description,
      isAsked: entry.ask ?? false,
    })),
    limits: config.limits,
  }));
