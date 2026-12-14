import type { PromptID, PromptOverride } from '../types';
import { buildPromptOverrideHash } from './build-prompt-override-hash';
import { promptRegistry } from './prompt-registry';

export function buildPromptVersion(id: PromptID, override: PromptOverride | undefined): string {
  const prompt = promptRegistry[id];

  return new Bun.CryptoHasher('sha256')
    .update(JSON.stringify([id, prompt.parts, prompt.template, buildPromptOverrideHash(override)]))
    .digest('hex');
}
