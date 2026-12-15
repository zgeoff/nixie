import type { LogRecord } from '@heynixie/log/records';
import type { Rule } from '@heynixie/policy/rules';
import { parseSealedRule } from '@heynixie/policy/rules';
import { z } from 'zod';
import type { TaskRulesBody } from './task-rules-body-schema';
import { storedTaskRulesBodySchema } from './task-rules-body-schema';

interface SealedRuleChange {
  readonly ruleID: string;
  readonly before: Rule | null;
  readonly after: Rule | null;
}

export interface SealedTaskRules {
  readonly body: TaskRulesBody;
  readonly changes: readonly SealedRuleChange[];
}

const erasableSchema = z.object({ body: storedTaskRulesBodySchema });

// The body of a job's rule change proposal whose sealed fields are readable, or null for an erased
// record or a rule this release no longer reads.
export function findSealedTaskRules(record: LogRecord): SealedTaskRules | null {
  if (record.erasable.status !== 'readable') {
    return null;
  }

  const parsed = erasableSchema.safeParse(record.erasable.fields);

  if (!parsed.success) {
    return null;
  }

  const changes: SealedRuleChange[] = [];

  for (const change of parsed.data.body.changes) {
    const before = findRule(change.ruleID, change.before);
    const after = findRule(change.ruleID, change.after);

    if (before === undefined || after === undefined) {
      return null;
    }

    changes.push({ ruleID: change.ruleID, before, after });
  }

  return { body: parsed.data.body, changes };
}

// undefined for a rule this release does not read
function findRule(
  ruleID: string,
  form: Readonly<Record<string, unknown>> | null,
): Rule | null | undefined {
  if (form === null) {
    return null;
  }

  const { id: _id, ...fields } = form;
  const rule = parseSealedRule(fields);

  return rule === null ? undefined : { ...rule, id: ruleID };
}
