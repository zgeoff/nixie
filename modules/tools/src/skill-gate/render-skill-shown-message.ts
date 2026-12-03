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

export interface ShownMessageTools {
  readonly mintFence: () => string;

  // what the recorder does to the text before the model reads it, such as cutting nixie's own
  // values, which leaves a marker that can be longer than the value
  readonly scrub: (text: string) => string;
}

// Every skill that fits, in the order given, and at least the first; the gate shows the rest at the
// tool's next call. The limit holds for the text as the recorder leaves it.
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
    let length = measure(sentence, renderBlock(skill, skill.text, fence));

    if (shown.length > 0 && length > maxShownCharacters) {
      break;
    }

    // Only a body that grew when its own values were cut runs past the limit alone, so the first
    // skill is cut until it fits.
    let text = skill.text;

    while (length > maxShownCharacters && text !== cutNote) {
      const kept = text.endsWith(cutNote) ? text.slice(0, -cutNote.length) : text;

      text = `${kept.slice(0, Math.max(0, kept.length - (length - maxShownCharacters) - cutNote.length))}${cutNote}`;
      length = measure(sentence, renderBlock(skill, text, fence));
    }

    shown.push(skill);
    blocks.push(renderBlock(skill, text, fence));
  }

  return { text: tools.scrub([renderSentence(tool, shown), ...blocks].join('\n\n')), shown };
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
