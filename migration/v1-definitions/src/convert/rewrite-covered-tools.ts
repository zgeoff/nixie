import { isRecord } from '@zgeoff/std';
import { V1_COVERED_TOOL_NAMES, V1_SDK_PREFIX } from '../constants.ts';

export interface RewrittenSkill {
  readonly text: string;

  // the v1 names this release has no tool for, which the skill no longer covers
  readonly dropped: readonly string[];
}

const FRONTMATTER = /^---\r?\n(?<frontmatter>[\s\S]*?)\r?\n---(?:\r?\n|$)/u;

// A SKILL.md with each covered tool under this release's name. A text with no frontmatter or no
// covered-tools list stays as it is, for skills_write to check.
export function rewriteCoveredTools(text: string): RewrittenSkill {
  const frontmatter = FRONTMATTER.exec(text)?.groups?.['frontmatter'];
  const fields = frontmatter === undefined ? null : parseFrontmatter(frontmatter);
  const covered = fields === null ? null : pickCoveredTools(fields);

  if (frontmatter === undefined || fields === null || covered === null) {
    return { text, dropped: [] };
  }

  const renamed = covered.map((name) => ({ name, renamed: pickV2ToolName(name) }));

  if (renamed.every((entry) => entry.renamed === entry.name)) {
    return { text, dropped: [] };
  }

  const kept = [
    ...new Set(renamed.flatMap((entry) => (entry.renamed === null ? [] : [entry.renamed]))),
  ];

  const rewritten = buildFrontmatter(frontmatter, kept, { ...fields, 'covered-tools': kept });

  return {
    text: text.replace(frontmatter, () => rewritten),
    dropped: renamed.flatMap((item) => (item.renamed === null ? [item.name] : [])),
  };
}

function parseFrontmatter(frontmatter: string): Readonly<Record<string, unknown>> | null {
  let fields: unknown;

  try {
    fields = Bun.YAML.parse(frontmatter);
  } catch {
    return null;
  }

  return isRecord(fields) ? fields : null;
}

function pickCoveredTools(fields: Readonly<Record<string, unknown>>): readonly string[] | null {
  const covered = fields['covered-tools'];

  return Array.isArray(covered) && covered.every((name: unknown) => typeof name === 'string')
    ? covered
    : null;
}

const V2_TOOL_NAMES: ReadonlySet<string> = new Set(V1_COVERED_TOOL_NAMES.values());

function pickV2ToolName(name: string): string | null {
  if (V2_TOOL_NAMES.has(name)) {
    return name;
  }

  const v1Name = name.startsWith(V1_SDK_PREFIX)
    ? [...V1_COVERED_TOOL_NAMES.keys()].find((key) => toV1SDKName(key) === name)
    : name;

  return V1_COVERED_TOOL_NAMES.get(v1Name ?? '') ?? null;
}

// v1 gave the model each tool's name with this prefix and every other character than a letter,
// digit, _ or - turned to _.
function toV1SDKName(name: string): string {
  return `${V1_SDK_PREFIX}${name.replaceAll(/[^a-zA-Z0-9_-]/gu, '_')}`;
}

// The entry runs to the next line at column 0 that starts a key, comment and blank lines included.
// When the edited text doesn't parse to the wanted fields, the fields are written out instead.
const NEXT_KEY = /^[^\s#-]/u;

function buildFrontmatter(
  frontmatter: string,
  kept: readonly string[],
  fields: Readonly<Record<string, unknown>>,
): string {
  const lines = frontmatter.split('\n');
  const start = lines.findIndex((line) => line.startsWith('covered-tools:'));
  const end = lines.findIndex((line, index) => index > start && NEXT_KEY.test(line));

  const edited =
    start === -1
      ? null
      : [
          ...lines.slice(0, start),
          `covered-tools: [${kept.join(', ')}]`,
          ...(end === -1 ? [] : lines.slice(end)),
        ].join('\n');

  return edited !== null && Bun.deepEquals(parseFrontmatter(edited), fields)
    ? edited
    : Bun.YAML.stringify(fields, null, 2);
}
