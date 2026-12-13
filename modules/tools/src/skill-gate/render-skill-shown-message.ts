import { renderFenced } from '@heynixie/wire/text';
import type { CoveringSkill } from './types';

export interface SkillShownMessage {
  readonly text: string;

  // the skills the text includes, in name order
  readonly shown: readonly CoveringSkill[];
}

const batchCharacters = 30_000;
const maxShownCharacters = 64_000;

export interface ShownMessageTools {
  readonly mintFence: () => string;

  // what the recorder does to the text before the model reads it, such as cutting nixie's own
  // values, which leaves a marker that can be longer than the value
  readonly scrub: (text: string) => string;
}

// Scrubbing can expand the first body past the batching target. Keep it whole because the
// transcript lets the model retry without reading the skill again.
export function renderSkillShownMessage(
  tool: string,
  skills: readonly CoveringSkill[],
  tools: ShownMessageTools,
): SkillShownMessage {
  const shown: CoveringSkill[] = [];
  const blocks: string[] = [];

  const measure = (sentence: string, block: string) =>
    tools.scrub([sentence, ...blocks, block].join('\n\n')).length;

  for (const skill of skills) {
    const fence = tools.mintFence();
    const sentence = renderSentence(tool, [...shown, skill]);
    const block = renderBlock(skill, skill.text, fence);
    const length = measure(sentence, block);

    if (shown.length === 0 && length > maxShownCharacters) {
      const instruction =
        tool === 'skill.read'
          ? 'Ask for a shorter version of the skill before retrying.'
          : 'Read the whole skill with skill.read before retrying.';

      return {
        text: `${tool} did not run. The instructions for ${skill.name} are too long to show here. ${instruction}`,
        shown: [],
      };
    }

    if (shown.length > 0 && length > batchCharacters) {
      break;
    }

    shown.push(skill);
    blocks.push(block);
  }

  return { text: [renderSentence(tool, shown), ...blocks].join('\n\n'), shown };
}

function renderSentence(tool: string, shown: readonly CoveringSkill[]): string {
  const names = shown.map((skill) => skill.name);

  const covers =
    names.length === 1
      ? `The skill ${names.join('')} covers it`
      : `The skills ${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''} cover it`;

  return `${tool} did not run. ${covers}. Follow the instructions below, then call ${tool} again if it still fits.`;
}

function renderBlock(skill: CoveringSkill, text: string, fence: string): string {
  return renderFenced({
    tag: 'tool-result',
    attributes: { source: 'untrusted' },
    text: `${renderHeader(skill)}\n${text}`,
    fence,
  });
}

function renderHeader(skill: CoveringSkill): string {
  return `skill ${skill.name}, version ${skill.skillHash}. ${renderFiles(skill.files)}`;
}

const maxFileListCharacters = 4000;

function renderFiles(files: readonly string[]): string {
  if (files.length === 0) {
    return 'It has no other files';
  }

  const listed: string[] = [];
  let length = 0;

  for (const file of files) {
    length += file.length + 2;

    if (length > maxFileListCharacters) {
      break;
    }

    listed.push(file);
  }

  const more = files.length - listed.length;
  const tail = more === 0 ? '' : `, and ${String(more)} more that skill.read lists`;

  return `Read these files with skill.read and a path. ${listed.join(', ')}${tail}`;
}
