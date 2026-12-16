import { isPatternMatch } from './is-pattern-match.ts';
import type { RuleBody } from './rules-file-schema.ts';
import type { RuleCatalog, RuleMatchFields } from './types.ts';
import { V1_TOOL_NAMES } from './v1-tool-names.ts';

// What reading one rule against this release found. A problem refuses the rules file; a warning
// keeps the rule.
export interface RuleIssues {
  readonly fields: RuleMatchFields;
  readonly except: readonly RuleMatchFields[] | undefined;
  readonly problems: readonly string[];
  readonly warnings: readonly string[];
}

type Fields = Pick<
  RuleBody,
  'tools' | 'effects' | 'contexts' | 'tasks' | 'checks' | 'destinations' | 'vaultGroups'
>;

// A value this release can't match makes its fields match fewer calls. Where that lets more calls
// run, in an ask or a deny or an allow's except block, the file is refused with the fix.
export function collectRuleIssues(id: string, body: RuleBody, catalog: RuleCatalog): RuleIssues {
  const isAllow = body.outcome === 'allow';
  const problems: string[] = [];
  const warnings: string[] = [];

  const pick = (fields: Fields, at: string, isLooser: boolean, parent: RuleMatchFields | null) => {
    const found = collectFieldIssues(fields, catalog, parent);

    warnings.push(...found.renamed.map((text) => `${at}${text}`));

    for (const text of found.unmatched) {
      if (isLooser) {
        problems.push(`${id}: ${at}${text}`);
      } else {
        warnings.push(`${at}${text}, so that part never matches`);
      }
    }

    return found.fields;
  };

  const fields = pick(body, '', !isAllow, null);

  const except = body.except?.map((block, index) =>
    pick(block, `except block ${String(index + 1)}: `, isAllow, fields),
  );

  return { fields, except, problems, warnings };
}

interface FieldIssues {
  readonly fields: RuleMatchFields;
  readonly renamed: readonly string[];
  readonly unmatched: readonly string[];
}

const JOB_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function collectFieldIssues(
  fields: Fields,
  catalog: RuleCatalog,
  parent: RuleMatchFields | null,
): FieldIssues {
  const renamed: string[] = [];
  const unmatched: string[] = [];

  const tools = fields.tools?.flatMap((name) => {
    if (name.includes('/')) {
      unmatched.push(
        `tools names the variant ${name}, but this release's operations have no variants; name the operation before the /`,
      );

      return [name];
    }

    if (name.includes('*')) {
      if (isAssistantPattern(catalog, name)) {
        return [name];
      }

      const operations = collectRenamedOperations(catalog, name);

      if (operations.length === 0) {
        unmatched.push(
          `tools names ${name}, which matches no operation of this release; name a pattern or an operation the grants list, such as memory.*`,
        );

        return [name];
      }

      renamed.push(
        `${name} matches v1's names for ${operations.join(', ')}, so the rule names those, and no operation v1 didn't have`,
      );

      return operations;
    }

    const old = catalog.has(name) ? undefined : V1_TOOL_NAMES[name];

    if (old?.kind === 'renamed') {
      renamed.push(`${name} is v1's name for ${old.operation}, so the rule names ${old.operation}`);

      return [old.operation];
    }

    if (!catalog.has(name)) {
      unmatched.push(
        `tools names ${name}, which no operation of this release is called; ${
          old?.kind === 'gone'
            ? old.fix
            : 'name an operation the grants list, such as notebook.write'
        }`,
      );
    }

    return [name];
  });

  for (const task of fields.tasks ?? []) {
    if (!JOB_ID_PATTERN.test(task)) {
      unmatched.push(
        `tasks names ${task}, but this release names a task by its job's ID, and v1's task names never match one; name the job's ID, or use contexts: [task] for every task`,
      );
    }
  }

  const scope = {
    tools: tools ?? parent?.tools,
    effects: fields.effects ?? parent?.effects,
  };

  for (const check of fields.checks ?? []) {
    const taken = collectArguments(catalog, scope);
    const name = check.arg.split('.')[0] ?? check.arg;

    if (taken !== null && !taken.has(name)) {
      unmatched.push(
        `checks the argument ${check.arg}, which no operation the rule can match takes; they take ${[...taken].toSorted().join(', ')}`,
      );
    }
  }

  return {
    fields: {
      ...(tools === undefined ? {} : { tools }),
      ...(fields.effects === undefined ? {} : { effects: fields.effects }),
      ...(fields.contexts === undefined ? {} : { contexts: fields.contexts }),
      ...(fields.tasks === undefined ? {} : { tasks: fields.tasks }),
      ...(fields.checks === undefined ? {} : { checks: fields.checks }),
      ...(fields.destinations === undefined ? {} : { destinations: fields.destinations }),
      ...(fields.vaultGroups === undefined ? {} : { vaultGroups: fields.vaultGroups }),
    },
    renamed,
    unmatched,
  };
}

// v1 matched a pattern against each tool a call could name; only the assistant's calls meet a rule.
function isAssistantPattern(catalog: RuleCatalog, pattern: string): boolean {
  return [...catalog].some(
    ([operation, entry]) => entry.isAssistant && isPatternMatch(pattern, operation),
  );
}

// The operations of v1's renamed tools that a v1 pattern matched, such as task.* for tasks.start,
// and never an operation v1 didn't have.
function collectRenamedOperations(catalog: RuleCatalog, pattern: string): readonly string[] {
  return Object.entries(V1_TOOL_NAMES).flatMap(([v1Name, entry]) =>
    entry.kind === 'renamed' && isPatternMatch(pattern, v1Name) && catalog.has(entry.operation)
      ? [entry.operation]
      : [],
  );
}

interface ArgumentScope {
  readonly tools: RuleMatchFields['tools'] | undefined;
  readonly effects: RuleMatchFields['effects'] | undefined;
}

// The arguments of every assistant operation the fields can match, or null when one of them
// declares no arguments, so a check can't be verified.
function collectArguments(catalog: RuleCatalog, scope: ArgumentScope): ReadonlySet<string> | null {
  const taken = new Set<string>();

  const tools = scope.tools;
  const wanted = scope.effects;

  for (const [operation, entry] of catalog) {
    const effects = entry.effects;

    if (
      !entry.isAssistant ||
      effects === null ||
      (tools !== undefined && !tools.some((pattern) => isPatternMatch(pattern, operation))) ||
      (wanted !== undefined && !effects.some((effect) => wanted.includes(effect)))
    ) {
      continue;
    }

    if (entry.arguments === null) {
      return null;
    }

    for (const name of entry.arguments) {
      taken.add(name);
    }
  }

  return taken.size === 0 ? null : taken;
}
