import { scrubText } from '@heynixie/egress/credential';
import { mintBlockID } from '@heynixie/wire/text';
import type { CallToolResult } from '@modelcontextprotocol/server';
import type { CallRecorder } from '../call-record/make-call-recorder';
import { buildMessage } from '../settle/build-message';
import { toCallToolResult } from '../settle/to-call-tool-result';
import { renderSkillShownMessage } from './render-skill-shown-message';
import type { CoveringSkill, SkillSightings } from './types';

export interface ShownCall {
  readonly tool: string;

  // the covering skills the context has not seen, in name order
  readonly unseen: readonly CoveringSkill[];

  // the values nixie holds as its own, which the recorder cuts from every result
  readonly ownValues: readonly string[];
}

// The call does not run, and its error result holds the skills' instructions. A skill counts as
// seen only once the record that holds its text commits.
export async function writeSkillShownCall(
  recorder: CallRecorder,
  sightings: SkillSightings,
  shownCall: ShownCall,
): Promise<CallToolResult> {
  const ownValues = shownCall.ownValues;

  const message = renderSkillShownMessage(shownCall.tool, shownCall.unseen, {
    mintFence: mintBlockID,
    scrub: (text) => (ownValues.length === 0 ? text : scrubText(text, ownValues)),
  });

  // the message holds the skills' text, which a vendored skill took from outside
  const settled = await recorder.writeUnrun(
    buildMessage('error', message.text, { source: 'untrusted' }),
  );

  for (const skill of message.shown) {
    sightings.add({ name: skill.name, skillHash: skill.skillHash });
  }

  return toCallToolResult(settled);
}
