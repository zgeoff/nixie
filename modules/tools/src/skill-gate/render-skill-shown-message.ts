import { renderFenced } from '@heynixie/wire/text';
import type { CoveringSkill } from './types';

export interface SkillShownMessage {
  readonly text: string;

  // the skills the text holds whole, in name order
  readonly shown: readonly CoveringSkill[];
}

// The guest cuts a tool result past 12,000 tokens, so a shown result stays within 30,000
// characters. A covering skill's body holds at most 24,000, which leaves room for the rest.
const maxShownCharacters = 30_000;
const cutNote = '\n[nixie cut the skill here; read the rest with skill.read]';

// Every skill that fits, in the order given, and at least the first; the gate shows the rest at the
// tool's next call.
export function renderSkillShownMessage(
  tool: string,
  skills: readonly CoveringSkill[],
  mintFence: () => string,
): SkillShownMessage {
  const shown: CoveringSkill[] = [];
  const blocks: string[] = [];

  for (const skill of skills) {
    const fence = mintFence();
    const sentence = renderSentence(tool, [...shown, skill]);
    const block = renderBlock(skill, skill.text, fence);
    const length = [sentence, ...blocks, block].join('\n\n').length;

    if (shown.length > 0 && length > maxShownCharacters) {
      break;
    }

    // Only a body that grew when the recorder's own values were cut from it runs past the limit
    // alone, so the first skill is cut to fit.
    const room = maxShownCharacters - (length - skill.text.length) - cutNote.length;

    const text =
      length > maxShownCharacters ? `${skill.text.slice(0, room)}${cutNote}` : skill.text;

    shown.push(skill);
    blocks.push(renderBlock(skill, text, fence));
  }

  return { text: [renderSentence(tool, shown), ...blocks].join('\n\n'), shown };
}

function renderSentence(tool: string, shown: readonly CoveringSkill[]): string {
  const names = shown.map((skill) => skill.name);

  const covers =
    names.length === 1
      ? `The skill ${names.join('')} covers it`
      : `The skills ${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''} cover it`;

  return `${tool} did not run. ${covers}: follow the instructions below, then call ${tool} again if it still fits.`;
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
  return `skill ${skill.name}, version ${skill.skillHash}; ${renderFiles(skill.files)}`;
}

const maxFileListCharacters = 4000;

function renderFiles(files: readonly string[]): string {
  if (files.length === 0) {
    return 'it has no other files';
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

  return `its other files, which skill.read reads with a path: ${listed.join(', ')}${tail}`;
}
