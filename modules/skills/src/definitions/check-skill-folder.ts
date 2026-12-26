import { findHiddenCharacter } from '@heynixie/text-edit';
import type { Skill } from '../types.ts';
import { buildContentHash } from './build-content-hash.ts';
import { MAX_FILE_BYTES } from './constants.ts';
import { normalizeLineEndings } from './normalize-line-endings.ts';
import { parseSkillFrontmatter } from './parse-skill-frontmatter.ts';

// A skill's files by their path inside its folder.
export type SkillFolder = ReadonlyMap<string, Uint8Array>;

interface SkillsProblem {
  readonly path: string;
  readonly reason: string;
}

export interface SkillCheck {
  readonly skill: Skill | null;
  readonly problems: readonly SkillsProblem[];
}

// The checks of a skill's folder. The hash covers the bytes with CRLF line ends turned to LF, so a
// checkout that rewrote them hashes as the commit does.
export function checkSkillFolder(
  name: string,
  folder: SkillFolder,
  sources: ReadonlyMap<string, string>,
): SkillCheck {
  const skillPath = `skills/${name}/SKILL.md`;

  const bytes = new Map([...folder].map(([path, raw]) => [path, normalizeLineEndings(raw)]));

  // The UTF-8 decoder drops a leading byte order mark unless told not to, and the hidden-character
  // check needs to see it.
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

  // A source decodes to itself unless its line ends changed or it held a lone surrogate, and
  // decoding a second copy of 10 MiB of files nearly doubles what the check holds.
  const texts = new Map(
    [...bytes].map(([path, content]) => {
      const source = sources.get(path);

      return [
        path,
        source !== undefined && content === folder.get(path) && source.isWellFormed()
          ? source
          : decoder.decode(content),
      ];
    }),
  );

  const text = texts.get('SKILL.md');
  const document = text === undefined ? null : parseSkillFrontmatter(text);
  const version = buildContentHash(bytes);

  const problems = [
    ...[...folder]
      .filter(([, raw]) => raw.byteLength > MAX_FILE_BYTES)
      .map(([path]) => ({
        path: `skills/${name}/${path}`,
        reason: `the file is past the ${String(MAX_FILE_BYTES)}-byte limit`,
      })),
    ...collectDocumentProblems(name, document).map((reason) => ({ path: skillPath, reason })),
    ...collectEscapedProblems(document, text).map((reason) => ({ path: skillPath, reason })),
    ...collectHiddenProblems(name, texts),
  ];

  if (problems.length > 0 || document?.kind !== 'parsed') {
    return { skill: null, problems };
  }

  return {
    skill: {
      name,
      description: document.description,
      version,
      body: document.body,
      files: texts,
      coveredTools: document.coveredTools,
    },
    problems: [],
  };
}

function collectDocumentProblems(
  name: string,
  document: ReturnType<typeof parseSkillFrontmatter> | null,
): readonly string[] {
  if (document === null) {
    return ['the skill has no SKILL.md'];
  }

  if (document.kind === 'refused') {
    return document.problems;
  }

  return document.name === name
    ? []
    : [`the name ${document.name} differs from its folder name ${name}`];
}

// YAML can write a hidden character as an escape, such as "\u202E". The file then shows it and the
// description, which the assistant's list and your page print, hides it.
function collectEscapedProblems(
  document: ReturnType<typeof parseSkillFrontmatter> | null,
  text: string | undefined,
): readonly string[] {
  if (document?.kind !== 'parsed' || text === undefined || findHiddenCharacter(text) !== null) {
    return [];
  }

  const hidden = findHiddenCharacter(document.description);

  return hidden === null
    ? []
    : [`description: it holds ${hidden.codePoint}, a hidden or bidirectional control character`];
}

function collectHiddenProblems(
  name: string,
  texts: ReadonlyMap<string, string>,
): readonly SkillsProblem[] {
  return [...texts].flatMap(([path, text]) => {
    const hidden = findHiddenCharacter(text);

    return hidden === null
      ? []
      : [
          {
            path: `skills/${name}/${path}`,
            reason: `line ${String(hidden.line)} holds ${hidden.codePoint}, a hidden or bidirectional control character`,
          },
        ];
  });
}
