import { useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';

const SKILL_READS = ['skills.list', 'skills.open', 'skills.notices'] as const;

// Reads every skill the page shows again, after a change.
export function useSkillReads(): () => Promise<void> {
  const queryClient = useQueryClient();

  return async () => {
    await Promise.all(
      SKILL_READS.map((name) =>
        queryClient.invalidateQueries({ queryKey: buildOperationKey(name) }),
      ),
    );
  };
}
