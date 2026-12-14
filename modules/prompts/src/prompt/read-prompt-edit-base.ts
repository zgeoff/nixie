import type { PromptSource, PromptTarget, PromptToolsContext, PromptsInForce } from '../types';
import { buildPromptOverrideHash } from './build-prompt-override-hash';
import { buildPromptVersion } from './build-prompt-version';

type LivePrompt = Pick<PromptsInForce, 'personaVersion' | 'prompts'> & { readonly persona: string };

export async function readPromptEditBase(
  context: Partial<Pick<PromptToolsContext, 'readSource'>>,
  id: PromptTarget,
  live: LivePrompt | null,
) {
  const override = id === 'persona' ? undefined : live?.prompts[id];
  const hash = id === 'persona' ? live?.personaVersion : buildPromptOverrideHash(override);

  const version =
    id === 'persona' ? (live?.personaVersion ?? '') : buildPromptVersion(id, override);

  let source: PromptSource | undefined;

  try {
    source = await context.readSource?.(id);
  } catch {
    return { version, pending: { status: 'unavailable' as const }, source: undefined };
  }

  if (!source || (source.queued !== true && !source.pullRequest && source.hash === hash)) {
    return { version, pending: null, source };
  }

  const status = source.pullRequest ? ('open' as const) : ('awaiting_promotion' as const);

  const pending = {
    status: source.queued === true ? ('queued' as const) : status,
    pullRequest: source.pullRequest?.url ?? null,
    version: new Bun.CryptoHasher('sha256')
      .update(
        JSON.stringify([
          version,
          source.hash,
          source.pullRequest,
          source.queued === true ? source.approvalID : null,
        ]),
      )
      .digest('hex'),
    ...(source.persona === undefined
      ? { parts: source.override?.parts ?? {}, template: source.override?.template ?? null }
      : { text: source.persona }),
  };

  return { version, pending, source };
}
