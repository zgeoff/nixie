import type { ListedSkill } from '../types.ts';

export interface SkillShownText {
  readonly text: string;

  // the skills the text holds, in name order
  readonly shown: readonly ListedSkill[];
}

const BATCH_CHARACTERS = 30_000;
const MAX_SHOWN_CHARACTERS = 64_000;

// The text for a call that waits on skills. It holds as many covering skills as fit in one batch,
// and always the first unless that one alone is past the limit. Each skill goes in a fenced block.
export function renderSkillShownText(
  tool: string,
  skills: readonly ListedSkill[],
  renderOutsideText: (text: string) => string,
): SkillShownText {
  const shown: ListedSkill[] = [];
  const blocks: string[] = [];

  for (const skill of skills) {
    const block = renderOutsideText(renderBlock(skill));
    const length = [renderSentence(tool, [...shown, skill]), ...blocks, block].join('\n\n').length;

    if (shown.length === 0 && length > MAX_SHOWN_CHARACTERS) {
      const instruction =
        tool === 'skills_read'
          ? 'Ask for a shorter version of the skill before you call it again.'
          : 'Read the whole skill with skills_read before you call it again.';

      return {
        text: `${tool} did not run. The instructions for ${skill.name} are too long to show here. ${instruction}`,
        shown: [],
      };
    }

    if (shown.length > 0 && length > BATCH_CHARACTERS) {
      break;
    }

    shown.push(skill);
    blocks.push(block);
  }

  return { text: [renderSentence(tool, shown), ...blocks].join('\n\n'), shown };
}

function renderBlock(skill: ListedSkill): string {
  return `skill ${skill.name}, version ${skill.version}. ${renderFiles(skill.files)}\n${skill.body}`;
}

const MAX_FILE_LIST_CHARACTERS = 4000;

function renderFiles(files: readonly string[]): string {
  if (files.length === 0) {
    return 'It has no other files';
  }

  const listed: string[] = [];
  let length = 0;

  for (const file of files) {
    length += file.length + 2;

    if (length > MAX_FILE_LIST_CHARACTERS) {
      break;
    }

    listed.push(file);
  }

  const more = files.length - listed.length;
  const tail = more === 0 ? '' : `, and ${String(more)} more that skills_read lists`;

  return `Read these files with skills_read and a path. ${listed.join(', ')}${tail}`;
}

function renderSentence(tool: string, shown: readonly ListedSkill[]): string {
  const names = shown.map((skill) => skill.name);

  const covers =
    names.length === 1
      ? `The skill ${names.join('')} covers it`
      : `The skills ${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''} cover it`;

  return `${tool} did not run. ${covers}. Follow the instructions below, then call ${tool} again if it still fits.`;
}
