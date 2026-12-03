import type { JSONObject } from '@heynixie/log/records';
import { parseJSONObject } from '@heynixie/log/records';
import { checkPromptOverride } from '@heynixie/prompts';
import { sandboxStartSchema } from '@heynixie/tasks/runner';
import { checkCallCaps } from '@heynixie/tools/caps';
import {
  collectHeldToolNames,
  findRenamedToolName,
  toRenamedCallCaps,
} from '@heynixie/tools/names';
import { z } from 'zod';
import { normalizeInstructions } from '../definition/normalize-instructions';
import { buildDefinitionHash } from './build-definition-hash';
import { collectDefinitionTools } from './collect-definition-tools';
import { collectNestedUnknownFields } from './collect-nested-unknown-fields';
import { definitionOnlyKeys, definitionOnlySchema, maxCallsSchema } from './definition-only-schema';
import { formatIssue } from './format-issue';
import { parseTrigger } from './parse-trigger';
import { taskIDPattern } from './task-id-pattern';
import type {
  SeedFault,
  TaskDefinition,
  TaskDefinitionWarning,
  TaskFolder,
  TaskSeedContext,
} from './types';

export interface FolderOutcome {
  readonly faults: readonly SeedFault[];
  readonly warnings: readonly TaskDefinitionWarning[];
  readonly definition: TaskDefinition | null;
}

// The order is the folder's faults, then the YAML, then the unknown fields that skip the definition,
// then every other fault, so a skipped definition is never refused for a fault in its known keys.
export function parseTaskFolder(
  folder: TaskFolder,
  context: TaskSeedContext,
  skillNames: readonly string[],
): FolderOutcome {
  const root = `tasks/${folder.id}`;
  const yaml = folder.files.get('task.yaml');

  const folderFaults: SeedFault[] = [
    ...(taskIDPattern.test(folder.id)
      ? []
      : [{ path: `${root}/`, fault: 'bad_id' as const, reasons: [] }]),
    ...(yaml === undefined
      ? [{ path: `${root}/`, fault: 'missing_task_yaml' as const, reasons: [] }]
      : []),
  ];

  if (yaml === undefined || folderFaults.length > 0) {
    return { faults: folderFaults, warnings: [], definition: null };
  }

  const yamlPath = `${root}/task.yaml`;
  const mapping = parseMapping(yaml);

  if (typeof mapping === 'string') {
    return {
      faults: [{ path: yamlPath, fault: 'bad_definition', reasons: [mapping] }],
      warnings: [],
      definition: null,
    };
  }

  if ('target' in mapping) {
    return {
      faults: [
        {
          path: yamlPath,
          fault: 'target_removed',
          reasons: [renderTargetRemoved(mapping['target'], folder.id)],
        },
      ],
      warnings: [],
      definition: null,
    };
  }

  const rest = Object.fromEntries(
    Object.entries(mapping).filter(
      ([key]) => key !== 'runner' && !definitionOnlyKeys.some((only) => only === key),
    ),
  );

  const start = sandboxStartSchema.safeParse(rest);

  const unknown = [
    ...('runner' in mapping ? ['runner'] : []),
    ...(start.success
      ? []
      : start.error.issues.flatMap((issue) =>
          issue.code === 'unrecognized_keys' ? issue.keys : [],
        )),
    ...collectNestedUnknownFields(mapping),
  ];

  if (unknown.length > 0) {
    return {
      faults: [],
      warnings: unknown.map((field) => ({
        kind: 'field_unknown',
        definition: folder.id,
        field,
      })),
      definition: null,
    };
  }

  const faults: SeedFault[] = [];

  if (!start.success) {
    faults.push({
      path: yamlPath,
      fault: 'start_refused',
      reasons: start.error.issues.map((issue) => formatIssue(issue)),
    });
  }

  const only = definitionOnlySchema.safeParse(mapping);

  if (!only.success) {
    faults.push({
      path: yamlPath,
      fault: 'bad_definition',
      reasons: only.error.issues.map((issue) => formatIssue(issue)),
    });
  }

  const trigger = parseTrigger(mapping['trigger']);

  if (trigger.status === 'refused') {
    faults.push({ path: yamlPath, fault: trigger.fault, reasons: trigger.reasons });
  }

  const maxCalls = maxCallsSchema.safeParse(mapping['maxCalls']);

  if (!maxCalls.success) {
    faults.push({
      path: yamlPath,
      fault: 'bad_max_calls',
      reasons: maxCalls.error.issues.map((issue) => formatIssue(issue)),
    });
  }

  if (only.success) {
    faults.push(
      ...collectStepFaults(root, folder, only.data.step),
      ...collectSkillFaults(yamlPath, only.data.skills, skillNames),
    );
  }

  const instructions = folder.files.get('instructions.md');

  if (instructions !== undefined && !isSlotsAccepted(instructions)) {
    faults.push({ path: `${root}/instructions.md`, fault: 'bad_slot', reasons: [] });
  }

  if (!start.success || !only.success || !maxCalls.success || trigger.status === 'refused') {
    return { faults, warnings: [], definition: null };
  }

  const dropped = dropUnknownTools(folder.id, start.data.tools, context.toolNames);

  const checked = context.checkTaskStart(
    { ...start.data, ...(dropped.tools === undefined ? {} : { tools: [...dropped.tools] }) },
    'file',
  );

  if (checked.status === 'refused') {
    faults.push({ path: yamlPath, fault: 'start_refused', reasons: checked.reasons });
  }

  const tools = collectDefinitionTools(dropped.tools);
  const caps = omitDroppedCaps(toRenamedCallCaps(maxCalls.data), dropped.warnings);
  const capReasons = checkCallCaps(caps, tools);

  if (capReasons.length > 0) {
    faults.push({ path: yamlPath, fault: 'bad_max_calls', reasons: capReasons });
  }

  if (faults.length > 0) {
    return { faults, warnings: dropped.warnings, definition: null };
  }

  // The form holds nixie's own names and the base tools, so a task run of the version gets them.
  // A file that lists no tools keeps the key out of the form and out of the hash.
  const form = parseJSONObject(
    JSON.stringify({
      ...start.data,
      ...(dropped.tools === undefined ? {} : { tools }),
      ...only.data,
      ...(only.data.skills === undefined
        ? {}
        : { skills: [...new Set(only.data.skills)].toSorted() }),
      trigger: trigger.trigger,
      maxCalls: caps,
    }),
  );

  return {
    faults: [],
    warnings: dropped.warnings,
    definition: buildTaskDefinition(folder, form, only.data.step?.file ?? null),
  };
}

const recordSchema = z.record(z.string(), z.unknown());

// A string is the sentence of the fault.
function parseMapping(text: string): Record<string, unknown> | string {
  let value: unknown;

  try {
    value = Bun.YAML.parse(text);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }

  const mapping = recordSchema.safeParse(value);

  return mapping.success ? mapping.data : 'task.yaml must hold a mapping of keys to values';
}

function renderTargetRemoved(target: unknown, id: string): string {
  return target === 'conversation'
    ? `target: conversation is gone. nixie moved this definition to a reminder; delete the folder tasks/${id}.`
    : 'target is gone, and every task definition runs as a task; delete the target line.';
}

function collectStepFaults(
  root: string,
  folder: TaskFolder,
  step: { readonly file: string } | null,
): SeedFault[] {
  const stepFile = step?.file ?? null;

  const missing =
    stepFile !== null && !folder.files.has(stepFile)
      ? [
          {
            path: `${root}/task.yaml`,
            fault: 'bad_definition' as const,
            reasons: [`step.file names ${stepFile}, which the folder lacks`],
          },
        ]
      : [];

  const unnamed = [...folder.files.keys()]
    .filter((name) => name.endsWith('.ts') && name !== stepFile)
    .map((name) => ({
      path: `${root}/${name}`,
      fault: 'unnamed_step_file' as const,
      reasons: [],
    }));

  return [...missing, ...unnamed];
}

function collectSkillFaults(
  path: string,
  listed: readonly string[] | undefined,
  skillNames: readonly string[],
): SeedFault[] {
  const known = new Set(skillNames);

  const unknown = [...new Set(listed)].filter((name) => !known.has(name));

  return unknown.length === 0
    ? []
    : [
        {
          path,
          fault: 'bad_definition',
          reasons: unknown.map((name) => `skills: no skill is named ${name}`),
        },
      ];
}

function isSlotsAccepted(text: string): boolean {
  return (
    checkPromptOverride('task', {
      parts: { instructions: normalizeInstructions(text) },
      template: null,
    }).length === 0
  );
}

function dropUnknownTools(
  definition: string,
  tools: readonly string[] | undefined,
  toolNames: readonly string[],
): { tools: readonly string[] | undefined; warnings: TaskDefinitionWarning[] } {
  if (tools === undefined) {
    return { tools: undefined, warnings: [] };
  }

  const names = collectHeldToolNames(tools, toolNames);

  const renamed = [...new Set(tools)].flatMap((from): TaskDefinitionWarning[] => {
    const to = findRenamedToolName(from);

    return to === null || names.unknown.includes(from)
      ? []
      : [{ kind: 'tool_renamed', definition, path: `tasks/${definition}/task.yaml`, from, to }];
  });

  return {
    tools: names.held,
    warnings: [
      ...renamed,
      ...names.unknown.map((tool): TaskDefinitionWarning => ({
        kind: 'tool_dropped',
        definition,
        tool,
      })),
    ],
  };
}

// A cap on a tool that the file listed and nothing registers goes with the tool, which the warning
// already reports, so a deployment that kept the cap of a deleted tool still loads.
function omitDroppedCaps(
  caps: Readonly<Record<string, number>>,
  warnings: readonly TaskDefinitionWarning[],
): Readonly<Record<string, number>> {
  const dropped = new Set(
    warnings.flatMap((warning) => (warning.kind === 'tool_dropped' ? [warning.tool] : [])),
  );

  return Object.fromEntries(Object.entries(caps).filter(([tool]) => !dropped.has(tool)));
}

function buildTaskDefinition(
  folder: TaskFolder,
  form: JSONObject,
  stepFile: string | null,
): TaskDefinition {
  const root = `tasks/${folder.id}`;
  const yaml = folder.files.get('task.yaml');
  const instructions = folder.files.get('instructions.md');
  const step = stepFile === null ? undefined : folder.files.get(stepFile);
  const files: Record<string, string> = {};

  if (yaml !== undefined) {
    files[`${root}/task.yaml`] = yaml;
  }

  if (instructions !== undefined) {
    files[`${root}/instructions.md`] = instructions;
  }

  if (stepFile !== null && step !== undefined) {
    files[`${root}/${stepFile}`] = step;
  }

  const hash = buildDefinitionHash({
    id: folder.id,
    form,
    instructions,
    step,
  });

  return { id: folder.id, hash, form, files };
}
