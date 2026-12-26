import { z } from 'zod';
import type { TaskHost } from './types.ts';

const noticeView = z.looseObject({ changeID: z.string(), kind: z.string(), undo: z.string() });
const NOTICES = z.object({ notices: z.array(noticeView) });

export async function readTaskNotices(ctx: TaskHost) {
  const read = await ctx.act('tasks.notices', {});

  return NOTICES.parse(read).notices;
}
