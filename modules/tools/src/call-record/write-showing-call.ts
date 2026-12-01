import { scrubText } from '@heynixie/egress/credential';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { buildMessage } from '../settle/build-message';
import { toCallToolResult } from '../settle/to-call-tool-result';
import { buildSkillShowingReply } from '../skill-showing/build-skill-showing-reply';
import type { SkillShowing } from '../skill-showing/types';
import type { CallRecorder } from './make-call-recorder';

// The bodies may be someone else's text, so the result settles as untrusted. The own values come out
// of each body before the reply is sized, because the marker that replaces one can be longer.
export async function writeShowingCall(
  recorder: CallRecorder,
  showing: SkillShowing,
  ownValues: readonly string[],
): Promise<CallToolResult> {
  const written = await recorder.writeCall(null);

  const reply = buildSkillShowingReply(
    showing.skills.map((skill) => ({ ...skill, body: scrubText(skill.body, ownValues) })),
  );

  const refused = await recorder.writeSettled(written.sequence, {
    ...buildMessage('error', reply.text, { source: 'untrusted' }),
    writeBeside: (tx, resultSequence) =>
      showing.writeShown(tx, { skillHashes: reply.skillHashes, resultSequence }),
  });

  return toCallToolResult(refused.settled);
}
