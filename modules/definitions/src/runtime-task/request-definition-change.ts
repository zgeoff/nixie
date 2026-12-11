import type { WriteTransaction } from '@heynixie/log/records';
import { parseJSONObject, withWriteTransaction } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import { readDefinitionsInForce } from '../definition/read-definitions-in-force';
import type { SeedResult } from '../rule/run-seed';
import { buildAuthorityHash } from '../task-rules/build-authority-hash';
import { pickTaskRulesMove } from '../task-rules/pick-task-rules-move';
import { readAuthorityHash } from '../task-rules/read-authority-hash';
import { withdrawTaskRulesProposal } from '../task-rules/withdraw-task-rules-proposal';
import { writeTaskRulesProposal } from '../task-rules/write-task-rules-proposal';
import { writeTaskRulesTakeBack } from '../task-rules/write-task-rules-take-back';
import type { DefinitionsTables } from '../types';
import type { TaskDefineInput } from './build-define-version';
import { buildDefineVersion } from './build-define-version';
import { isFileOnlyVersion } from './is-file-only-version';
import type { DefinitionRequest } from './pick-definition-move';
import { pickDefinitionMove } from './pick-definition-move';
import { readDefinitionHead } from './read-definition-head';
import { readRepoHash } from './read-repo-hash';
import type { StoredTaskDefinition } from './stored-task-definition';
import type { DefinitionChangeResult, DefinitionRefusal, DefinitionsContext } from './types';
import { writeDefinitionChange } from './write-definition-change';

export type DefinitionChangeRequest =
  | { readonly kind: 'define'; readonly input: TaskDefineInput }
  | { readonly kind: 'undefine'; readonly definitionID: string };

interface WrittenChange {
  readonly definitionID: string;
  readonly changeID: string;
  readonly shortID: string;
  readonly seed: SeedResult;
  readonly ruleProposal: string | null;
}

// Only the 2 write tools call it, so its caller is always the conversation. The calling step's own
// check runs before the seed and again in the write, so a step that a forget cut changes nothing.
export async function requestDefinitionChange(
  context: DefinitionsContext,
  request: DefinitionChangeRequest,
  requireUncut?: (tx: WriteTransaction) => Promise<void>,
): Promise<DefinitionChangeResult> {
  if (requireUncut !== undefined) {
    await withWriteTransaction(context.log.writer, requireUncut);
  }

  if (request.kind === 'undefine') {
    await runSeedBeforeDecision(context);
  }

  const target = buildTarget(context, request);

  if (target.status === 'refused') {
    return target;
  }

  const readAccounts = context.readConnectionAccounts;
  const accounts = readAccounts === undefined ? new Map<string, string>() : await readAccounts();

  const written = await withWriteTransaction(
    context.log.writer,
    async (tx): Promise<DefinitionChangeResult | WrittenChange> => {
      await requireUncut?.(tx);

      const inForce = await readDefinitionsInForce(tx);

      if (inForce === null) {
        throw new Error('no definitions are in force yet');
      }

      const repo = await readRepoHash(tx, inForce, target.definitionID);
      const head = await readDefinitionHead(tx, target.definitionID);

      const hashInForce = head?.state === 'in_force' ? head.hash : repo;

      const decision = pickDefinitionMove(
        {
          repo,
          head,
          now: context.log.writer.clock.now(),
          isFileOnly: await probeFileOnly(tx, hashInForce),
        },
        target.request,
      );

      if (decision.status === 'refused') {
        return decision;
      }

      const taskInForce = inForce.tasks.find((task) => task.id === target.definitionID);

      const taskRules = pickTaskRulesMove({
        kind: request.kind,
        before: taskInForce === undefined ? null : await readAuthorityHash(tx, taskInForce.hash),
        after: target.version === null ? null : buildAuthorityHash(target.version),
      });

      if (taskRules.takeBack !== null) {
        await writeTaskRulesTakeBack(tx, context.log, {
          taskID: target.definitionID,
          cause: taskRules.takeBack,
        });

        await withdrawTaskRulesProposal(tx, context.log, target.definitionID);
      }

      const change = await writeDefinitionChange(tx, context, {
        inForce,
        move: decision,
        version: target.version,
      });

      const ruleProposal =
        taskRules.isProposing && target.version !== null
          ? await writeTaskRulesProposal(tx, context, {
              definitionHash: target.version.hash,
              accounts,
            })
          : null;

      return { ...change, definitionID: target.definitionID, ruleProposal };
    },
  );

  if (!('seed' in written)) {
    return written;
  }

  context.onSeeded(written.seed);
  context.wakeExport();

  return {
    status: 'changed',
    definitionID: written.definitionID,
    changeID: written.changeID,
    shortID: written.shortID,
    ...(written.ruleProposal === null ? {} : { ruleProposal: written.ruleProposal }),
  };
}

// The seed of the definitions source runs outside the transaction, so a merge that no seed has read
// counts. When it fails or is refused, the decision goes on with the repo version last read.
async function runSeedBeforeDecision(context: DefinitionsContext): Promise<void> {
  await context.runSeed().catch(() => null);
}

type ChangeTarget =
  | {
      readonly status: 'ready';
      readonly definitionID: string;
      readonly request: DefinitionRequest;
      readonly version: StoredTaskDefinition | null;
    }
  | { readonly status: 'refused'; readonly refusal: DefinitionRefusal };

function buildTarget(context: DefinitionsContext, request: DefinitionChangeRequest): ChangeTarget {
  if (request.kind === 'undefine') {
    return {
      status: 'ready',
      definitionID: request.definitionID,
      request: { kind: 'undefine', definitionID: request.definitionID },
      version: null,
    };
  }

  const built = buildDefineVersion(request.input, context);

  if (built.status === 'invalid') {
    return { status: 'refused', refusal: { code: 'INVALID', reasons: built.reasons } };
  }

  const definitionID = built.definition.definitionID;

  return {
    status: 'ready',
    definitionID,
    request: {
      kind: 'define',
      definitionID,
      isReplace: request.input.definitionID !== undefined,
      version: { hash: built.definition.hash, oneShotAt: built.oneShotAt },
    },
    version: built.definition,
  };
}

// Whether the body of the version in force holds what task.define cannot set
async function probeFileOnly(db: Kysely<unknown>, hash: string | null): Promise<boolean> {
  if (hash === null) {
    return false;
  }

  const row = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('task_definition_versions')
    .select(['form', 'files'])
    .where('definition_hash', '=', hash)
    .executeTakeFirst();

  if (row === undefined) {
    return false;
  }

  return isFileOnlyVersion({
    form: parseJSONObject(row.form),
    files: z.record(z.string(), z.string()).parse(JSON.parse(row.files)),
  });
}
