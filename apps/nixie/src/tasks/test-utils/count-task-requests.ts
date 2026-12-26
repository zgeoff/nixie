import type { TaskHost } from './types.ts';

export function countTaskRequests(ctx: TaskHost, name: string) {
  return ctx.requests.filter(ctx.isFor(name)).length;
}
