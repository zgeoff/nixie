import { createShortID } from '@heynixie/db/database';
import {
  loadSkillVersions,
  readDefinitionsInForce,
  readLatestWrittenSkill,
  writeWrittenSkillState,
} from '@heynixie/definitions';
import type { LogTables, WriteTransaction } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { defineResolvedTool } from '@heynixie/tools/definition';
import type { ToolCall, ToolContext, ToolDefinition, ToolRun } from '@heynixie/tools/definition';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { SkillToolsContext } from '../types';
import { pickSkillRetirement } from './pick-skill-retirement';
import { skillNameInput } from './skill-name-input';
import { skillsRetiredCodec } from './skills-retired-codec';
import { writeAppliedSkillInTransaction } from './write-applied-skill';

const inputSchema = z.strictObject({
  name: skillNameInput.describe('The name of a skill you wrote, such as invoice-format.'),
  retired: z
    .boolean()
    .exactOptional()
    .describe('Leave out to retire the skill. Give false to restore it.'),
});

const runInput = inputSchema.extend({ writeID: z.string() });

export function buildSkillRetireTool(context: SkillToolsContext): ToolDefinition {
  return defineResolvedTool({
    name: 'skill.retire',
    description:
      'Retires a skill you wrote or restores one you retired, and returns its name and whether ' +
      'it is retired. Use it to take an obsolete procedure off your skill list without losing ' +
      'its files. You cannot retire a skill from the definitions repo or a skill installed from elsewhere.',
    input: inputSchema,
    runInput,
    output: z.strictObject({ name: z.string(), retired: z.boolean() }),
    declaration: {
      effects: ['write'],
      destinations: [],
      amount: null,
      content: [],
      results: { name: 'owner_data', retired: 'owner_data' },
    },
    execution: 'direct',
    resolveInput: async (input, tool) => {
      const parsed = inputSchema.safeParse(input);

      if (!parsed.success) {
        return { status: 'ok', input };
      }

      const target = await readTarget(context.log.writer.db, parsed.data, tool.run);

      return target === null
        ? {
            status: 'error',
            message:
              parsed.data.retired === false
                ? 'You can only restore a skill you retired, and only while its name is free.'
                : 'You can only retire an active skill you wrote yourself.',
          }
        : { status: 'ok', input: { ...parsed.data, writeID: target.written.writeID } };
    },
    run: async (call, tool) => {
      const applied = await withWriteTransaction(context.log.writer, (tx) =>
        writeRetirement(tx, context, call, tool),
      );

      if (!applied) {
        return {
          status: 'error',
          message: 'The skill changed before the request took effect. Check its current version.',
        };
      }

      const refreshed = await context
        .runInForceSeed()
        .then(() => true)
        .catch(() => false);

      const active = context.readInForce()?.skills.some((skill) => skill.name === call.input.name);

      if (!refreshed || active === undefined || active === (call.input.retired ?? true)) {
        return {
          status: 'error',
          message:
            'The change was saved but the skill catalog has not caught up. Check again later.',
        };
      }

      return {
        status: 'ok',
        result: { name: call.input.name, retired: call.input.retired ?? true },
      };
    },
  });
}

async function readTarget(
  db: Kysely<unknown>,
  input: z.output<typeof inputSchema>,
  run: ToolRun,
  expectedID?: string,
) {
  if (run.skills !== undefined && !run.skills.includes(input.name)) {
    return null;
  }

  const written = await readLatestWrittenSkill(db, input.name);
  const inForce = await readDefinitionsInForce(db);

  if (inForce === null || written === null) {
    return null;
  }

  const active = inForce.skills.find((skill) => skill.name === input.name);
  const records = db.$extendTables<LogTables>().selectFrom('records').select('sequence');

  const retirement =
    input.retired === false
      ? await records
          .where('kind', '=', skillsRetiredCodec.kind)
          .where(sql`json_extract(payload, '$.approvalID')`, '=', written.approvalID)
          .executeTakeFirst()
      : undefined;

  const ownerEdit =
    written.approvalIDs.length === 0
      ? undefined
      : await records
          .where('kind', '=', 'skills.write_approved')
          .where(sql`json_extract(payload, '$.isEdited')`, '=', 1)
          .where(sql`json_extract(payload, '$.approvalID')`, 'in', written.approvalIDs)
          .executeTakeFirst();

  const plan = pickSkillRetirement(
    {
      writeID: written.writeID,
      hasSource: written.hasSource,
      isOwnerEdited: ownerEdit !== undefined,
      isNameFree: active === undefined,
      isActive:
        active?.origin === 'nixie' &&
        active.skillHash === written.skillHash &&
        written.state === 'in_force',
      isRetired: written.state === 'retired',
      isAssistantRetired: retirement !== undefined,
    },
    expectedID,
    input.retired,
  );

  return plan === 'refused'
    ? null
    : {
        plan,
        written,
        definitions: { snapshotHash: inForce.snapshotHash, personaVersion: inForce.personaVersion },
      };
}

async function writeRetirement(
  tx: WriteTransaction,
  context: SkillToolsContext,
  call: ToolCall<z.output<typeof runInput>>,
  tool: ToolContext,
): Promise<boolean> {
  const run = tool.run;
  const input = call.input;

  await run.requireUncut?.(tx);

  const target = await readTarget(tx, input, run, input.writeID);

  if (target === null) {
    return false;
  }

  const written = target.written;
  const definitions = target.definitions;
  const at = context.clock.now();

  if (target.plan === 'restore') {
    const versions = await loadSkillVersions(tx, [written.skillHash]);

    const skill = versions.get(written.skillHash);

    invariant(skill);

    return writeAppliedSkillInTransaction(tx, context.log, {
      skill,
      baseHash: null,
      writeID: createShortID(),
      at,
      definitions,
      thread: run.thread,
      rule: tool.allowedBy ?? null,
      provenance: { callID: call.callID, runID: run.runID, profile: run.model.profile },
    });
  }

  const approvalID = written.approvalID;

  await writeWrittenSkillState(tx, { approvalID, at, to: 'retired' });

  await writeRecordsInTransaction(tx, context.log, [
    {
      kind: skillsRetiredCodec.kind,
      thread: run.thread,
      definitions,
      payload: skillsRetiredCodec.encode({
        approvalID,
        name: input.name,
        skillHash: written.skillHash,
        callID: call.callID,
      }),
    },
  ]);

  return true;
}
