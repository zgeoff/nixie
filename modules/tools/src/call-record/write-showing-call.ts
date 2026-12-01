import type { CallToolResult } from '@modelcontextprotocol/server';
import { buildMessage } from '../settle/build-message';
import { toCallToolResult } from '../settle/to-call-tool-result';
import { buildSkillShowingReply } from '../skill-showing/build-skill-showing-reply';
import type { SkillShowing } from '../skill-showing/types';
import type { CallRecorder } from './make-call-recorder';

// Refuses the call with the skills it shows. The bodies may be someone else's text, so the result
// settles as untrusted, and each body carries its own fence. The skills are marked shown in the
// transaction of the result, so a body counts only once its result commits.
export async function writeShowingCall(
  recorder: CallRecorder,
  showing: SkillShowing,
): Promise<CallToolResult> {
  const written = await recorder.writeCall(null);

  const reply = buildSkillShowingReply(showing.skills);

  const refused = await recorder.writeSettled(written.sequence, {
    ...buildMessage('error', reply.text, { source: 'untrusted' }),
    writeBeside: (tx, resultSequence) =>
      showing.writeShown(tx, { skillHashes: reply.skillHashes, resultSequence }),
  });

  return toCallToolResult(refused.settled);
}
