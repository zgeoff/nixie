import type { RuleFileEntry } from '@heynixie/policy/rules';
import { toRuleForm } from '@heynixie/policy/rules';
import { findRenamedToolName, renamedToolNames } from '@heynixie/tools/names';
import type { ToolRenameWarning } from '../types';

export interface RenamedRules {
  readonly rules: readonly RuleFileEntry[];
  readonly warnings: readonly ToolRenameWarning[];
}

// Moves each rule, or except block, that lists a tool by the name of an earlier release to the
// tool's current name, with one warning for each old name of a file. The list is sorted and
// deduplicated again, so a rule hashes as it does when its file already holds the current names.
export function renameRuleTools(entries: readonly RuleFileEntry[]): RenamedRules {
  const warnings: ToolRenameWarning[] = [];

  const seen = new Set<string>();

  const rules = entries.map((entry) => {
    const lists = [entry.rule.tools, ...(entry.rule.except ?? []).map((block) => block.tools)];

    for (const from of lists.flatMap((listed) => listed ?? [])) {
      const to = findRenamedToolName(from);
      const key = `${entry.path}\n${from}`;

      if (to !== null && !seen.has(key)) {
        seen.add(key);
        warnings.push({ kind: 'tool_renamed', path: entry.path, from, to });
      }
    }

    warnings.push(...collectConditionWarnings(entry));

    if (
      !lists.some((listed) => (listed ?? []).some((tool) => findRenamedToolName(tool) !== null))
    ) {
      return entry;
    }

    return {
      ...entry,
      rule: toRuleForm({
        ...renameTools(entry.rule),
        ...(entry.rule.except === undefined
          ? {}
          : { except: entry.rule.except.map((block) => renameTools(block)) }),
      }),
    };
  });

  return { rules, warnings };
}

// A condition that compares the tool to an old name can't be rewritten safely, so it is only named.
function collectConditionWarnings(entry: RuleFileEntry): ToolRenameWarning[] {
  const cel = entry.rule.cel;

  if (cel === undefined) {
    return [];
  }

  return [...renamedToolNames]
    .filter(([from]) => cel.includes(`"${from}"`) || cel.includes(`'${from}'`))
    .map(([from, to]) => ({
      kind: 'condition_names_renamed_tool',
      path: entry.path,
      ruleID: entry.rule.id,
      from,
      to,
    }));
}

// The fields with each tool moved to its current name. The form sorts and deduplicates the list.
function renameTools<Fields extends { readonly tools?: readonly string[] | undefined }>(
  fields: Fields,
): Fields {
  return fields.tools === undefined
    ? fields
    : { ...fields, tools: fields.tools.map((tool) => findRenamedToolName(tool) ?? tool) };
}
