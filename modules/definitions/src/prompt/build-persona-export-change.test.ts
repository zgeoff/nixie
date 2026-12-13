import { expect, test } from 'bun:test';
import { defaultSizeLimits } from '../utils/default-size-limits';
import { buildPersonaExportChange } from './build-persona-export-change';

test('it refuses a replacement persona that takes the whole snapshot one byte over the limit', () => {
  const sizes = new Map<string, number>([['persona.md', 1]]);

  let remaining = defaultSizeLimits.maxTotalBytes - 1;

  while (remaining > 0) {
    const bytes = Math.min(defaultSizeLimits.maxFileBytes, remaining);

    sizes.set(`prompts/section-${sizes.size}.md`, bytes);

    remaining -= bytes;
  }

  const proposal = {
    approvalID: 'approval-a',
    proposalID: 'proposal-a',
    promptID: 'persona' as const,
    baseHash: 'base-a',
    entry: {},
    files: [{ path: 'persona.md', text: 'é' }],
    reason: 'Use the accented name.',
    text: { agentName: null, ownerName: 'Parker' },
  };

  expect(() => buildPersonaExportChange(proposal, sizes)).toThrowWithMessage(
    Error,
    'The proposed persona takes the definitions past the total size limit.',
  );
});
