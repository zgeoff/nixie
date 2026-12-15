import { readPromptApproval } from '@heynixie/prompts';
import type { PromptSource, PromptTarget, PromptsTables } from '@heynixie/prompts';
import type { Kysely } from 'kysely';
import type { DefinitionsRepo, DefinitionsTables } from '../types';
import { parsePromptOverrides } from '../utils/parse-prompt-overrides';
import { readRepoPrompt } from './read-repo-prompt';

export async function readPromptSource(
  db: Kysely<unknown>,
  repo: DefinitionsRepo,
  id: PromptTarget,
): Promise<PromptSource> {
  const approval = await db
    .$extendTables<PromptsTables & DefinitionsTables>()
    .selectFrom('prompt_approvals as approval')
    .leftJoin('prompt_exports as export', 'export.approval_id', 'approval.approval_id')
    .select(['approval.approval_id', 'export.state'])
    .where('approval.prompt_id', '=', id)
    .where('approval.state', '=', 'current')
    .executeTakeFirst();

  const remote = await readRepoPrompt(repo, id);

  const source = { ...remote, approvalID: approval?.approval_id ?? null };

  if (approval?.state !== null) {
    return source;
  }

  const queued = await readPromptApproval(db, approval.approval_id);

  const previous = queued.source;

  if (
    previous &&
    (previous.hash !== remote.hash ||
      previous.revision !== (remote.pullRequest?.revision ?? null) ||
      previous.number !== (remote.pullRequest?.number ?? null))
  ) {
    return source;
  }

  if (id === 'persona') {
    return { ...source, queued: true, persona: queued.files[0]?.text };
  }

  const texts = new Map(queued.files.map((file) => [file.path, file.text]));

  const override = parsePromptOverrides({ [id]: queued.entry }, texts).prompts[id];

  return { ...source, queued: true, override };
}
