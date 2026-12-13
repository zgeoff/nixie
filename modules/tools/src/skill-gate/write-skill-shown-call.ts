import { mintBlockID } from '@heynixie/wire/text';
import type { CallToolResult } from '@modelcontextprotocol/server';
import invariant from 'tiny-invariant';
import type { CallRecorder } from '../call-record/make-call-recorder';
import { buildMessage } from '../settle/build-message';
import { toCallToolResult } from '../settle/to-call-tool-result';
import { renderSkillShownMessage } from './render-skill-shown-message';
import type { CoveringSkill } from './types';

export async function writeSkillShownCall(
  recorder: CallRecorder,
  tool: string,
  unseen: readonly CoveringSkill[],
): Promise<CallToolResult> {
  const written = await recorder.writeCall(null, (_called, scrub) => {
    const message = renderSkillShownMessage(tool, unseen, { mintFence: mintBlockID, scrub });

    return {
      ...buildMessage('error', message.text, { source: 'untrusted' }),
      skillsShown: message.shown.map((skill) => ({ name: skill.name, skillHash: skill.skillHash })),
    };
  });

  invariant(written.result, 'a call showing a skill writes its result with its call');

  return toCallToolResult(written.result.settled);
}
