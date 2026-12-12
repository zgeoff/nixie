import { z } from 'zod';
import { reusedIDErrors } from './reused-id-errors';
import { signedIn } from './signed-in';

const operationSchema = z.enum(['add', 'change', 'remove', 'undo']);

const headSchema = z.object({
  changeID: z.string(),
  shortID: z.string(),
  operation: operationSchema,
});

const replacedSchema = z.object({ head: headSchema });

const undo = signedIn.errors(reusedIDErrors).errors({
  NOT_STARTED: { message: 'Task definitions are not ready yet' },
  NOT_FOUND: { message: 'No change has this ID' },
  REPLACED: {
    message: 'A later change replaced this one',
    data: replacedSchema,
  },
  REPO_MOVED: {
    message: 'The definitions repo changed this definition since',
    data: z.object({ seedSequence: z.int().nonnegative() }),
  },
  NOT_IN_FORCE: {
    message: 'The change is no longer in force',
    data: z.object({ cause: z.enum(['one_shot_fired', 'one_shot_skipped', 'kept_repo']) }),
  },
  ONE_SHOT_OVER_REPO: {
    message: 'A one-time trigger cannot go back over a definition in the repo',
  },
  ONE_SHOT_PAST: { message: 'The time of that one-time trigger has passed' },
});

const writtenSkill = signedIn.errors({
  NOT_FOUND: { message: 'No skill nixie wrote has this approval ID' },
});

const skillFileChangeSchema = z.object({
  path: z.string(),

  // null when the file is absent from that version
  before: z.string().nullable(),
  after: z.string().nullable(),
});

export const definitionsContract = {
  // What a skill nixie wrote changed from the version the definitions repo puts in force, which an
  // undo restores.
  readSkillChange: writtenSkill.input(z.object({ approvalID: z.string().min(1).max(64) })).output(
    z.object({
      name: z.string(),
      isInForce: z.boolean(),
      isInRepo: z.boolean(),
      files: z.array(skillFileChangeSchema),
    }),
  ),

  // Retires a skill nixie wrote, so the definitions repo's version of it is in force again.
  undoSkill: writtenSkill
    .errors({ NOT_IN_FORCE: { message: 'The skill nixie wrote is no longer in force' } })
    .input(z.object({ approvalID: z.string().min(1).max(64) }))
    .output(z.object({ approvalID: z.string() })),

  // A change ID or a short ID names the change. No tool reaches it.
  undo: undo
    .input(z.object({ clientActionID: z.uuid(), changeID: z.string().min(1).max(64) }))
    .output(
      z.object({
        definitionID: z.string(),
        changeID: z.string(),
        restored: z.literal('repo').optional(),
      }),
    ),
};
