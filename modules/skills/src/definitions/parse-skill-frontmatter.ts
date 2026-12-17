import { isRecord } from '@zgeoff/std';
import { MAX_COVERING_BODY_CHARACTERS } from '../constants.ts';

export type SkillDocument =
  | {
      readonly kind: 'parsed';
      readonly name: string;
      readonly description: string;
      readonly coveredTools: readonly string[];
      readonly body: string;
    }
  | { readonly kind: 'refused'; readonly problems: readonly string[] };

// The Agent Skills frontmatter as v1 checked it. The format leaves other fields to each product, so
// an unknown field is kept out and refused nowhere.
export function parseSkillFrontmatter(text: string): SkillDocument {
  const match = /^---\n(?<yaml>[\s\S]*?)\n---(?:\n|$)/u.exec(text);
  const yaml = match?.groups?.['yaml'];

  if (match === null || yaml === undefined) {
    return refuse(['the file does not open with YAML frontmatter between --- lines']);
  }

  const fields = parseYAML(yaml);

  if (fields instanceof Error) {
    return refuse([`the frontmatter is not YAML: ${fields.message}`]);
  }

  if (!isRecord(fields)) {
    return refuse(['the frontmatter is not a YAML mapping']);
  }

  const name = fields['name'];
  const description = fields['description'];
  const coveredTools = fields['covered-tools'] ?? [];
  const body = text.slice(match[0].length);

  const problems = [
    ...collectNameProblems(name),
    ...collectDescriptionProblems(description),
    ...collectOptionalProblems(fields),
    ...collectCoveredProblems(coveredTools, body),
  ];

  if (
    problems.length > 0 ||
    typeof name !== 'string' ||
    typeof description !== 'string' ||
    !isStringList(coveredTools)
  ) {
    return refuse(problems);
  }

  return { kind: 'parsed', name, description, coveredTools, body };
}

function refuse(problems: readonly string[]): SkillDocument {
  return { kind: 'refused', problems };
}

function parseYAML(yaml: string): unknown {
  try {
    return Bun.YAML.parse(yaml);
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

function collectNameProblems(name: unknown): readonly string[] {
  if (typeof name !== 'string' || name.length === 0) {
    return ["name: write the skill's name"];
  }

  return name.length <= 64 && SKILL_NAME_PATTERN.test(name)
    ? []
    : ['name: use lowercase letters, digits and single hyphens inside the name, up to 64'];
}

function collectDescriptionProblems(description: unknown): readonly string[] {
  if (typeof description !== 'string' || description.trim().length === 0) {
    return ['description: the description is empty'];
  }

  return description.length <= 1024 ? [] : ['description: keep it within 1,024 characters'];
}

function collectOptionalProblems(fields: Readonly<Record<string, unknown>>): readonly string[] {
  const license = fields['license'];
  const compatibility = fields['compatibility'];
  const metadata = fields['metadata'];
  const allowedTools = fields['allowed-tools'];

  return [
    ...(license === undefined || (typeof license === 'string' && license.length > 0)
      ? []
      : ['license: write the license as text']),
    ...(compatibility === undefined ||
    (typeof compatibility === 'string' && compatibility.length > 0 && compatibility.length <= 500)
      ? []
      : ['compatibility: write it as text of up to 500 characters']),
    ...(metadata === undefined ||
    (isRecord(metadata) && Object.values(metadata).every((value) => typeof value === 'string'))
      ? []
      : ['metadata: write a mapping of text values']),
    ...(allowedTools === undefined || typeof allowedTools === 'string'
      ? []
      : ['allowed-tools: write it as text']),
  ];
}

const MAX_COVERED_TOOLS = 64;

function collectCoveredProblems(coveredTools: unknown, body: string): readonly string[] {
  if (!isStringList(coveredTools) || coveredTools.some((tool) => tool.length === 0)) {
    return ['covered-tools: write a list of tool names'];
  }

  if (coveredTools.length > MAX_COVERED_TOOLS) {
    return [`covered-tools: name at most ${String(MAX_COVERED_TOOLS)} tools`];
  }

  return coveredTools.length > 0 && body.length > MAX_COVERING_BODY_CHARACTERS
    ? [
        `covered-tools: a skill that covers tools keeps its body within ${MAX_COVERING_BODY_CHARACTERS.toLocaleString('en-US')} characters, and this body holds ${body.length.toLocaleString('en-US')}`,
      ]
    : [];
}

function isStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === 'string');
}
