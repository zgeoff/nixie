import { COMPACTION_PROMPT } from '@heynixie/agent';
import { CALL_PROMPT } from '@heynixie/calls';
import { instructions } from '@heynixie/instructions';
import type { InstructionsOptions, ThreadPromptPorts } from '@heynixie/instructions';
import type { Log } from '@heynixie/kernel';
import { logPromptsWithoutSafety } from './log-prompts-without-safety.ts';
import { logUnusedPrompts } from './log-unused-prompts.ts';
import { THREAD_PLACEMENTS } from './thread-placements.ts';

export function buildNixieInstructions(
  isOwner: NonNullable<InstructionsOptions['isOwner']>,
  threads: ThreadPromptPorts,
  log: Log,
) {
  return instructions({
    isOwner,
    threads,
    threadPlacements: THREAD_PLACEMENTS,
    onSafetyMissing: (missing) => {
      logPromptsWithoutSafety(log, missing);
    },
    onUnused: (unused) => {
      logUnusedPrompts(log, unused);
    },
    prompts: {
      compaction: {
        ...COMPACTION_PROMPT,
        about: 'the instruction that shortens a long conversation',
      },
      call: { ...CALL_PROMPT, about: 'the instruction for talking on a call' },
    },
  });
}
