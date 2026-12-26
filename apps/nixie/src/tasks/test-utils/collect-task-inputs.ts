import type { TaskHost } from './types.ts';

export function collectTaskInputs(ctx: TaskHost, name: string) {
  const request = ctx.requests.findLast(ctx.isFor(name));

  return (request?.messages ?? []).flatMap((message) =>
    message.role === 'user' ? [message.text] : [],
  );
}
