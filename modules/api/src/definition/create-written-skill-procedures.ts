// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { WrittenSkillStateError, readWrittenSkillChange } from '@heynixie/definitions';
import type { SkillAnswerContext } from '@heynixie/skills';
import { writeWrittenSkillResolution } from '@heynixie/skills';
import { requireCaller } from '../memory/require-caller';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';

export function createWrittenSkillProcedures(context: APIContext & SkillAnswerContext) {
  const definitions = apiImplementer.definitions;

  return {
    readSkillChange: definitions.readSkillChange.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const change = await readWrittenSkillChange(context.log.writer.db, options.input.approvalID);

      if (change === null) {
        throw options.errors.NOT_FOUND();
      }

      return {
        name: change.name,
        isInForce: change.isInForce,
        isInRepo: change.isInRepo,
        files: [...change.files],
      };
    }),

    // The undo is the user acting from a signed-in device, so it takes no passkey tap, and it runs
    // the same retire as keeping the definitions repo's version from the command line.
    undoSkill: definitions.undoSkill.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const approvalID = options.input.approvalID;

      const change = await readWrittenSkillChange(context.log.writer.db, approvalID);

      if (change === null) {
        throw options.errors.NOT_FOUND();
      }

      try {
        await writeWrittenSkillResolution(context, { approvalID, keep: 'definitions' });
      } catch (error) {
        if (error instanceof WrittenSkillStateError) {
          throw options.errors.NOT_IN_FORCE();
        }

        throw error;
      }

      return { approvalID };
    }),
  };
}
