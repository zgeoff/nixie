import type { SkillsTest } from './types.ts';

export function openThread(ctx: SkillsTest, threadID: string) {
  return ctx.kernel.host.capability(
    { id: 'assistant', label: 'the assistant' },
    ['skills.read', 'skills.write', 'skills.edit', 'skills.retire', 'skills.restore'],
    { cause: [{ type: 'threads.thread', id: threadID }] },
  );
}
