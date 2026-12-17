import { isRecord } from '@zgeoff/std';
import { checkPromptOverride } from '../prompt/check-prompt-override.ts';
import { RETIRED_NAMES } from '../prompt/constants.ts';
import { PROMPT_IDS, promptRegistry } from '../prompt/prompt-registry.ts';
import type {
  DefinitionsProblem,
  ParsedDefinitions,
  PromptID,
  PromptOverride,
  ReadDefinitionFile,
} from '../types.ts';
import { normalizeInstructions } from './normalize-instructions.ts';

const MANIFEST_PATH = 'nixie.yaml';
const PERSONA_PATH = 'persona.md';

// The v1 definitions format that added prompt overrides.
const PROMPTS_FORMAT = 3;

// The manifest fields that need no warning: this reader checks format, and the skills reader takes
// the conversation's skills.
const APPLIED_FIELDS = new Set(['format', 'skills']);

// The owner's own definitions folder, as v1 kept it: persona.md, and nixie.yaml naming the files
// that override parts of a prompt. A folder with neither gives no persona and no overrides.
export async function readDefinitions(read: ReadDefinitionFile): Promise<ParsedDefinitions> {
  const [personaText, manifestText] = await Promise.all([read(PERSONA_PATH), read(MANIFEST_PATH)]);

  const persona = normalizeInstructions(personaText ?? '').trim();

  if (manifestText === undefined) {
    return { kind: 'parsed', definitions: { persona, prompts: {}, warnings: [] } };
  }

  const manifest = parseManifest(manifestText);

  if (manifest.kind === 'refused') {
    return manifest;
  }

  const prompts = manifest.format >= PROMPTS_FORMAT ? manifest.fields['prompts'] : undefined;
  const partPaths = collectPartPaths(prompts);

  const partTexts = await Promise.all(partPaths.map((path) => read(path)));

  const overrides = parsePromptOverrides(
    prompts,
    new Map(partPaths.map((path, index) => [path, partTexts[index]])),
  );

  if (overrides.problems.length > 0) {
    return { kind: 'refused', problems: overrides.problems };
  }

  const unread = Object.keys(manifest.fields)
    .filter((field) => !APPLIED_FIELDS.has(field) && (field !== 'prompts' || prompts === undefined))
    .toSorted()
    .map((field) => ({
      path: MANIFEST_PATH,
      reason: `${field} is set, and this release doesn't apply it`,
    }));

  return {
    kind: 'parsed',
    definitions: {
      persona,
      prompts: overrides.prompts,
      warnings: [...unread, ...overrides.warnings],
    },
  };
}

interface Refused {
  readonly kind: 'refused';
  readonly problems: readonly DefinitionsProblem[];
}

type Manifest =
  | {
      readonly kind: 'read';
      readonly format: number;
      readonly fields: Readonly<Record<string, unknown>>;
    }
  | Refused;

// v1 read formats 2 to 7, and 7 is the newest it wrote.
const READABLE_FORMATS = [2, 3, 4, 5, 6, 7];

function parseManifest(text: string): Manifest {
  let parsed: unknown;

  try {
    parsed = Bun.YAML.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    return refuse(reason);
  }

  if (!isRecord(parsed)) {
    return refuse('the manifest must be a YAML mapping');
  }

  const format = parsed['format'];

  if (typeof format !== 'number' || !Number.isInteger(format)) {
    return refuse('format must be a whole number');
  }

  if (!READABLE_FORMATS.includes(format)) {
    return refuse(
      `format ${format} is not one this release reads, which is ${READABLE_FORMATS.join(', ')}`,
    );
  }

  return { kind: 'read', format, fields: parsed };
}

function refuse(reason: string): Refused {
  return { kind: 'refused', problems: [{ path: MANIFEST_PATH, reason }] };
}

// The part files the manifest names for a part this release renders, inside the folder; a path
// outside it is never read.
function collectPartPaths(prompts: unknown): readonly string[] {
  if (!isRecord(prompts)) {
    return [];
  }

  return Object.entries(prompts).flatMap(([id, entry]) => {
    if (!isPromptID(id) || !isRecord(entry)) {
      return [];
    }

    const partNames: readonly string[] = Object.keys(promptRegistry[id].parts);

    return Object.entries(entry).flatMap(([key, value]) =>
      partNames.includes(key) && typeof value === 'string' && isInsideFolder(value) ? [value] : [],
    );
  });
}

const PROMPT_ID_NAMES: readonly string[] = PROMPT_IDS;

function isPromptID(value: string): value is PromptID {
  return PROMPT_ID_NAMES.includes(value);
}

const BACKSLASH = String.fromCodePoint(92);

// A relative path with no step up, so a manifest can't name a file outside its folder.
function isInsideFolder(path: string): boolean {
  return (
    !path.startsWith('/') &&
    !path.includes(BACKSLASH) &&
    path.split('/').every((segment) => segment !== '..' && segment !== '' && segment !== '.')
  );
}

interface ParsedOverrides {
  readonly prompts: Partial<Record<PromptID, PromptOverride>>;
  readonly problems: readonly DefinitionsProblem[];
  readonly warnings: readonly DefinitionsProblem[];
}

type PartTexts = ReadonlyMap<string, string | undefined>;

function parsePromptOverrides(manifest: unknown, partTexts: PartTexts): ParsedOverrides {
  const prompts: Partial<Record<PromptID, PromptOverride>> = {};
  const problems: DefinitionsProblem[] = [];
  const warnings: DefinitionsProblem[] = [];

  if (manifest === undefined || manifest === null) {
    return { prompts, problems, warnings };
  }

  if (!isRecord(manifest)) {
    problems.push({ path: MANIFEST_PATH, reason: 'prompts must be a mapping' });

    return { prompts, problems, warnings };
  }

  for (const [id, entry] of Object.entries(manifest)) {
    if (id === 'compaction') {
      warnings.push({
        path: MANIFEST_PATH,
        reason: "prompts.compaction is set, and this release doesn't apply a compaction override",
      });

      continue;
    }

    if (!isPromptID(id)) {
      problems.push({
        path: MANIFEST_PATH,
        reason: `prompts.${id}: there is no such prompt; the prompts are ${PROMPT_IDS.join(', ')}`,
      });

      continue;
    }

    const parsed = parsePromptEntry(id, entry, partTexts);

    problems.push(...parsed.problems);

    if (parsed.override !== null) {
      prompts[id] = parsed.override;
    }
  }

  return { prompts, problems, warnings };
}

interface ParsedEntry {
  readonly override: PromptOverride | null;
  readonly problems: readonly DefinitionsProblem[];
}

function parsePromptEntry(id: PromptID, entry: unknown, partTexts: PartTexts): ParsedEntry {
  if (entry === undefined || entry === null) {
    return { override: null, problems: [] };
  }

  if (!isRecord(entry)) {
    return {
      override: null,
      problems: [{ path: MANIFEST_PATH, reason: `prompts.${id} must be a mapping` }],
    };
  }

  const partNames = Object.keys(promptRegistry[id].parts);
  const parts: Record<string, string> = {};

  const partPaths = new Map<string, string>();

  const problems: DefinitionsProblem[] = [];
  let template: string | null = null;

  for (const [key, value] of Object.entries(entry)) {
    const problem = pickEntryProblem(id, key, value, partNames);

    if (problem !== null) {
      problems.push({ path: MANIFEST_PATH, reason: problem });
      continue;
    }

    if (typeof value !== 'string') {
      continue;
    }

    if (key === '_template') {
      template = trimLineBreaks(value);
      continue;
    }

    const text = partTexts.get(value);

    if (text === undefined) {
      problems.push({
        path: MANIFEST_PATH,
        reason: `prompts.${id}.${key}: the definitions hold no file ${value}`,
      });

      continue;
    }

    parts[key] = trimLineBreaks(text);

    partPaths.set(key, value);
  }

  if (Object.keys(parts).length === 0 && template === null) {
    return { override: null, problems };
  }

  const override = { parts, template };

  const checked = checkPromptOverride(id, override).map((problem) => ({
    path: problem.part === null ? MANIFEST_PATH : (partPaths.get(problem.part) ?? MANIFEST_PATH),
    reason: problem.reason,
  }));

  return { override, problems: [...problems, ...checked] };
}

function pickEntryProblem(
  id: PromptID,
  key: string,
  value: unknown,
  partNames: readonly string[],
): string | null {
  if (typeof value !== 'string') {
    return `prompts.${id}.${key} must be a string`;
  }

  if (key === '_template') {
    return null;
  }

  if (!partNames.includes(key)) {
    const fix =
      RETIRED_NAMES[key] ??
      `the ${id} prompt has no such part; its parts are ${partNames.join(', ')}`;

    return `prompts.${id}.${key}: ${fix}`;
  }

  return isInsideFolder(value)
    ? null
    : `prompts.${id}.${key}: name a file inside the definitions folder, such as prompts/${key}.md`;
}

// An editor ends a file, and a YAML block scalar ends its text, with a line break that the
// prompt's own layout never wants.
function trimLineBreaks(text: string): string {
  return text.replace(/(?:\r\n|\r|\n)+$/u, '');
}
