import type { ConversionItem } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import type { ConversionAct, ConversionPlan } from '../types.ts';
import { rewriteCoveredTools } from './rewrite-covered-tools.ts';

const MANIFEST_PATH = 'nixie.yaml';
const PERSONA_PATH = 'persona.md';

// The owner's persona, prompt overrides and skills, read from v1's definitions folder as v1 read
// them, as the acts that write each in this release. The operations check each act.
export function collectConversionPlan(files: ReadonlyMap<string, Uint8Array>): ConversionPlan {
  const texts = decodeTexts(files);
  const manifest = parseManifest(texts.get(MANIFEST_PATH));

  const parts = [
    { acts: [], unrepresentable: manifest.unrepresentable },
    collectPersonaActs(texts.get(PERSONA_PATH)),
    collectPromptActs(manifest.fields, texts),
    collectSkillActs(manifest.fields, texts),
  ];

  return {
    acts: parts.flatMap((part) => part.acts),
    unrepresentable: parts.flatMap((part) => part.unrepresentable),
  };
}

// A file that is not UTF-8 text reads as null.
function decodeTexts(files: ReadonlyMap<string, Uint8Array>): ReadonlyMap<string, string | null> {
  const decoder = new TextDecoder('utf-8', { fatal: true });

  return new Map(
    [...files].map(([path, bytes]) => {
      try {
        return [path, decoder.decode(bytes)];
      } catch {
        return [path, null];
      }
    }),
  );
}

interface Manifest {
  readonly fields: Readonly<Record<string, unknown>> | null;
  readonly unrepresentable: readonly ConversionItem[];
}

function parseManifest(text: string | null | undefined): Manifest {
  if (text === undefined) {
    return { fields: null, unrepresentable: [] };
  }

  let parsed: unknown;

  try {
    parsed = text === null ? null : Bun.YAML.parse(text);
  } catch {
    parsed = null;
  }

  return isRecord(parsed)
    ? { fields: parsed, unrepresentable: [] }
    : {
        fields: null,
        unrepresentable: [
          {
            what: MANIFEST_PATH,
            detail:
              "the import can't read it as a YAML mapping, so its prompt overrides are not converted and every skill in the folder is",
          },
        ],
      };
}

interface Collected {
  readonly acts: readonly ConversionAct[];
  readonly unrepresentable: readonly ConversionItem[];
}

function collectPersonaActs(text: string | null | undefined): Collected {
  if (text === null) {
    return {
      acts: [],
      unrepresentable: [{ what: 'persona', detail: `${PERSONA_PATH} is not UTF-8 text` }],
    };
  }

  return text === undefined || text.trim() === ''
    ? { acts: [], unrepresentable: [] }
    : {
        acts: [
          {
            what: 'persona',
            operation: 'instructions.change',
            input: { kind: 'persona', text, base: null },
          },
        ],
        unrepresentable: [],
      };
}

// The v1 definitions format that added prompt overrides.
const PROMPTS_FORMAT = 3;

function collectPromptActs(
  fields: Readonly<Record<string, unknown>> | null,
  texts: ReadonlyMap<string, string | null>,
): Collected {
  const format = fields?.['format'];

  const prompts =
    typeof format === 'number' && format >= PROMPTS_FORMAT ? fields?.['prompts'] : null;

  if (!isRecord(prompts)) {
    return { acts: [], unrepresentable: [] };
  }

  const collected = Object.entries(prompts).flatMap(([id, entry]) => {
    const act = entry === null || entry === undefined ? null : collectPromptAct(id, entry, texts);

    return act === null ? [] : [act];
  });

  return {
    acts: collected.flatMap((item) => (item.kind === 'act' ? [item.act] : [])),
    unrepresentable: collected.flatMap((item) => (item.kind === 'item' ? [item.item] : [])),
  };
}

type PromptAct =
  | { readonly kind: 'act'; readonly act: ConversionAct }
  | { readonly kind: 'item'; readonly item: ConversionItem };

const PROMPT_IDS: readonly string[] = ['session', 'task'];

function collectPromptAct(
  id: string,
  entry: unknown,
  texts: ReadonlyMap<string, string | null>,
): PromptAct | null {
  const what = `prompt ${id}`;

  if (!PROMPT_IDS.includes(id)) {
    const detail =
      id === 'compaction'
        ? 'this release has no compaction prompt to override'
        : `this release has no ${id} prompt; its prompts are ${PROMPT_IDS.join(' and ')}`;

    return { kind: 'item', item: { what, detail } };
  }

  if (!isRecord(entry)) {
    return { kind: 'item', item: { what, detail: `prompts.${id} is not a mapping` } };
  }

  const parts: Record<string, string> = {};
  let template: string | null = null;

  for (const [key, value] of Object.entries(entry)) {
    if (typeof value !== 'string') {
      return { kind: 'item', item: { what, detail: `prompts.${id}.${key} is not text` } };
    }

    if (key === '_template') {
      template = trimLineBreaks(value);
      continue;
    }

    const text = texts.get(value);

    if (text === undefined || text === null) {
      return {
        kind: 'item',
        item: {
          what,
          detail: `prompts.${id}.${key} names ${value}, which the folder holds as no text file`,
        },
      };
    }

    parts[key] = trimLineBreaks(text);
  }

  // v1 ran no override for an entry with no parts and no template, such as session: {}.
  if (Object.keys(parts).length === 0 && template === null) {
    return null;
  }

  return {
    kind: 'act',
    act: {
      what,
      operation: 'instructions.change',
      input: { kind: 'override', prompt: id, parts, template, base: null },
    },
  };
}

// An editor ends a file, and a YAML block scalar ends its text, with a line break that the
// prompt's own layout never wants.
function trimLineBreaks(text: string): string {
  return text.replace(/(?:\r\n|\r|\n)+$/u, '');
}

function collectSkillActs(
  fields: Readonly<Record<string, unknown>> | null,
  texts: ReadonlyMap<string, string | null>,
): Collected {
  const folders = collectSkillFolders(texts);
  const listed = fields?.['skills'];
  const names = [...folders.keys()].toSorted();
  const isListedFor = (name: string) => !Array.isArray(listed) || listed.includes(name);

  const featureSkills = Array.isArray(listed)
    ? listed.filter((name): name is string => typeof name === 'string' && name.includes(':'))
    : [];

  const taskUsers = collectTaskSkillUsers(texts);

  const collected = names.map((name) =>
    isListedFor(name)
      ? collectSkillAct(name, folders.get(name) ?? new Map())
      : {
          acts: [],
          unrepresentable: [
            { what: `skill ${name}`, detail: pickUnlistedSkillDetail(taskUsers.get(name) ?? []) },
          ],
        },
  );

  return {
    acts: collected.flatMap((item) => item.acts),
    unrepresentable: [
      ...featureSkills.map((name) => ({
        what: `skill ${name}`,
        detail: 'it came with a v1 feature, and this release has no such skill',
      })),
      ...collected.flatMap((item) => item.unrepresentable),
    ],
  };
}

const SKILLS_LOCK_PATH = 'skills/skills.lock.json';

// Each skill's files by their path inside its folder, from skills/<name>/<path>.
function collectSkillFolders(
  texts: ReadonlyMap<string, string | null>,
): ReadonlyMap<string, ReadonlyMap<string, string | null>> {
  const folders = new Map<string, Map<string, string | null>>();

  for (const [path, text] of texts) {
    const [root, name, ...rest] = path.split('/');

    if (root !== 'skills' || name === undefined || rest.length === 0 || path === SKILLS_LOCK_PATH) {
      continue;
    }

    const folder = folders.get(name) ?? new Map<string, string | null>();

    folder.set(rest.join('/'), text);
    folders.set(name, folder);
  }

  return folders;
}

const TASK_DEFINITION = /^tasks\/(?<task>[^/]+)\/task\.yaml$/u;

// The v1 tasks that name each skill in the skills list of their task.yaml, by skill name.
function collectTaskSkillUsers(
  texts: ReadonlyMap<string, string | null>,
): ReadonlyMap<string, readonly string[]> {
  const users = new Map<string, string[]>();

  for (const [path, text] of [...texts].toSorted(([left], [right]) => (left < right ? -1 : 1))) {
    const task = TASK_DEFINITION.exec(path)?.groups?.['task'];

    if (task === undefined || text === null) {
      continue;
    }

    for (const name of pickTaskSkills(text)) {
      users.set(name, [...(users.get(name) ?? []), task]);
    }
  }

  return users;
}

function pickTaskSkills(text: string): readonly string[] {
  let parsed: unknown;

  try {
    parsed = Bun.YAML.parse(text);
  } catch {
    return [];
  }

  const listed = isRecord(parsed) ? parsed['skills'] : null;

  return Array.isArray(listed)
    ? [...new Set(listed.filter((name): name is string => typeof name === 'string'))]
    : [];
}

function collectSkillAct(name: string, folder: ReadonlyMap<string, string | null>): Collected {
  const what = `skill ${name}`;
  const binary = [...folder].find(([, text]) => text === null);

  if (binary !== undefined) {
    return {
      acts: [],
      unrepresentable: [
        {
          what,
          detail: `${binary[0]} is not UTF-8 text, and a skill in this release holds only text`,
        },
      ],
    };
  }

  const rewritten = rewriteCoveredTools(folder.get('SKILL.md') ?? '');

  const files = [...folder]
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(([path, text]) => ({ path, text: path === 'SKILL.md' ? rewritten.text : (text ?? '') }));

  return {
    acts: [{ what, operation: 'skills.write', input: { name, files } }],
    unrepresentable: rewritten.dropped.map((tool) => ({
      what: `${what} covered tool ${tool}`,
      detail: 'this release has no tool for it, so the skill shows before no call of it',
    })),
  };
}

function pickUnlistedSkillDetail(tasks: readonly string[]): string {
  return tasks.length === 0
    ? "v1 kept it out of the conversation's skills in nixie.yaml, and this release gives the assistant every skill of yours, so the import leaves it out"
    : `v1 kept it out of the conversation's skills in nixie.yaml but the v1 tasks ${tasks.join(', ')} name it, and this release gives the assistant every skill of yours, so the import leaves it out and those tasks lose it`;
}
