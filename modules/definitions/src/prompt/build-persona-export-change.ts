import type { PromptApproval } from '@heynixie/prompts';
import invariant from 'tiny-invariant';
import { buildSnapshotBytes } from '../snapshot/build-snapshot-bytes';
import type { DefinitionsChange } from '../types';
import { defaultSizeLimits } from '../utils/default-size-limits';
import type { PromptExportText } from './build-prompt-export-change';
import { checkPromptProposal } from './check-prompt-proposal';
import { toPromptExportBranch } from './to-prompt-export-branch';

export function buildPersonaExportChange(
  input: PromptApproval & { readonly text: PromptExportText },
  sizes: ReadonlyMap<string, number>,
): DefinitionsChange {
  const problems = checkPromptProposal({ id: 'persona', entry: input.entry, files: input.files });
  const [file] = input.files;

  invariant(file && problems.length === 0, 'the approval holds only a valid persona.md');

  const files = new Map([['persona.md', file.text]]);

  if (buildSnapshotBytes(sizes, files) > defaultSizeLimits.maxTotalBytes) {
    throw new Error('The proposed persona takes the definitions past the total size limit.');
  }

  const agent = input.text.agentName ?? 'nixie';
  const title = `Update the persona with the version ${agent} proposed`;

  const reason = input.reason
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');

  return {
    branch: toPromptExportBranch('persona'),
    title,
    message: title,
    body: `${agent} proposed this change to the shared persona.\n\n${reason}\n\nThe change applies after you merge this pull request and promote \`live\`.\n`,
    files,
  };
}
