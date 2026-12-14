import { buildPromptOverrideHash } from '@heynixie/prompts';
import type { PromptSource, PromptTarget } from '@heynixie/prompts';
import { z } from 'zod';
import { isDefinitionsPath } from '../definition/is-definitions-path';
import { normalizeInstructions } from '../definition/normalize-instructions';
import type { DefinitionsRepo } from '../types';
import { buildSHA256 } from '../utils/build-sha256';
import { definitionsFormats } from '../utils/definitions-formats';
import { manifestPromptsSchema } from '../utils/manifest-prompts-schema';
import { parsePromptOverrides } from '../utils/parse-prompt-overrides';
import { toPromptExportBranch } from './to-prompt-export-branch';

export async function readRepoPrompt(
  repo: DefinitionsRepo,
  id: PromptTarget,
  base?: string,
): Promise<Omit<PromptSource, 'approvalID'>> {
  const pullRequest = await repo.readOpenPullRequest(toPromptExportBranch(id));

  const known = pullRequest?.revision ?? base;
  const revision = known === undefined ? await repo.readBaseRevision() : known;

  if (id === 'persona') {
    const text = await repo.readFile('persona.md', revision);

    if (text === null) {
      throw new Error('The definitions repository has no persona.');
    }

    const persona = normalizeInstructions(text);

    return { pullRequest, persona, override: undefined, hash: buildSHA256(persona) };
  }

  const manifest = await repo.readFile('nixie.yaml', revision);

  if (manifest === null) {
    throw new Error('The definitions repository has no manifest.');
  }

  const parsed = z
    .object({ format: z.number(), prompts: z.unknown().optional() })
    .parse(Bun.YAML.parse(manifest));

  const prompts =
    parsed.format >= definitionsFormats.prompts
      ? manifestPromptsSchema.optional().parse(parsed.prompts)
      : undefined;

  const entry = prompts?.[id];

  const sharedPaths = Object.entries(prompts ?? {}).flatMap(([name, parts]) =>
    name === id
      ? []
      : Object.entries(parts ?? {}).flatMap(([part, path]) =>
          part !== '_template' && typeof path === 'string' ? [path] : [],
        ),
  );

  const texts = new Map<string, string>();

  for (const [key, path] of Object.entries(entry ?? {})) {
    if (key === '_template' || typeof path !== 'string') {
      continue;
    }

    if (!isDefinitionsPath(path)) {
      throw new Error('The prompt names a file outside the definitions.');
    }

    const text = await repo.readFile(path, revision);

    if (text !== null) {
      texts.set(path, text);
    }
  }

  const selected = entry === undefined ? undefined : { [id]: entry };
  const override = parsePromptOverrides(selected, texts).prompts[id];

  return {
    sharedPaths,
    pullRequest,
    override,
    persona: undefined,
    hash: buildPromptOverrideHash(override),
  };
}
