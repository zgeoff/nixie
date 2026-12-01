import { mintBlockID, recallPageLimitBytes, renderFenced } from '@heynixie/wire/text';
import type { SkillToShow } from './types';

export interface SkillShowingReply {
  readonly text: string;

  // each skill the text shows or names, which the call marks shown
  readonly skillHashes: readonly string[];
}

const oneSentence =
  'This call did not run. Read the skill below, which is written for this tool, then make the call again.';

const manySentence =
  'This call did not run. Read the skills below, which are written for this tool, then make the call again.';

// The CLI cuts a result past its token limit, and a cut would drop a body's end and its closing
// fence, so the reply keeps to the bound a recall page keeps to. A body past the room left gets a
// line that names the skill, and a skill whose line no longer fits waits for the next call.
export function buildSkillShowingReply(skills: readonly SkillToShow[]): SkillShowingReply {
  const parts: string[] = [];
  const skillHashes: string[] = [];
  let bytes = countBytes(manySentence);

  for (const skill of skills) {
    const part = pickSkillPart(skill, recallPageLimitBytes - bytes);

    if (part === null) {
      break;
    }

    parts.push(part);
    skillHashes.push(skill.skillHash);

    bytes += countBytes(part) + 2;
  }

  const sentence = skillHashes.length === 1 ? oneSentence : manySentence;

  return { text: [sentence, ...parts].join('\n\n'), skillHashes };
}

function countBytes(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

function pickSkillPart(skill: SkillToShow, roomBytes: number): string | null {
  const fenced = renderFenced({
    tag: 'tool-result',
    attributes: { source: 'untrusted', skill: skill.name, version: skill.skillHash },
    text: skill.body,
    fence: mintBlockID(),
  });

  if (countBytes(fenced) + 2 <= roomBytes) {
    return fenced;
  }

  const named = `Read the skill \`${skill.name}\` with skill_read too; it is too long to show here.`;

  return countBytes(named) + 2 <= roomBytes ? named : null;
}
