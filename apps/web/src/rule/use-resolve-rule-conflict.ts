import { ORPCError } from '@orpc/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeRuleError } from './describe-rule-error';

type ConflictChoice = 'nixie' | 'repo';

// What the page showed of the conflict: the change and the repo's version that a choice settles.
export interface ShownConflict {
  readonly ruleID: string;
  readonly changeID: string;
  readonly repoHash: string | null;
}

interface ConflictRequest extends ShownConflict {
  readonly keep: ConflictChoice;
}

export type ResolvedRule =
  | { readonly kind: 'applies'; readonly ruleID: string; readonly sentence: string }
  | { readonly kind: 'gone'; readonly ruleID: string }
  | { readonly kind: 'unread'; readonly ruleID: string };

export interface RuleConflictResolver {
  readonly resolve: (conflict: ShownConflict, keep: ConflictChoice) => void;
  readonly isPending: boolean;
  readonly resolved: readonly ResolvedRule[];
  readonly message: string | null;
}

// Resolves a conflict, then reads the rule to show the version that now applies.
export function useResolveRuleConflict(): RuleConflictResolver {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const [resolved, setResolved] = useState<readonly ResolvedRule[]>([]);

  const mutation = useMutation({
    mutationFn: async (choice: ConflictRequest) => {
      await nixie.client.rules.resolveConflict(choice);

      return readResolvedRule(nixie.client, choice.ruleID);
    },
    onSuccess: (rule) => {
      setResolved((earlier) => [...earlier.filter((entry) => entry.ruleID !== rule.ruleID), rule]);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: nixie.queryUtils.rules.listConflicts.key() }),
  });

  return {
    resolve: (conflict, keep) => {
      mutation.mutate({
        ruleID: conflict.ruleID,
        changeID: conflict.changeID,
        repoHash: conflict.repoHash,
        keep,
      });
    },
    isPending: mutation.isPending,
    resolved,
    message: mutation.isError ? (describeRuleError(mutation.error)[0] ?? null) : null,
  };
}

// The choice is saved by now, so a read that fails says so apart from a rule that is gone.
async function readResolvedRule(
  client: ReturnType<typeof useNixieClient>['client'],
  ruleID: string,
): Promise<ResolvedRule> {
  try {
    const rule = await client.rules.readRule({ ruleID });

    return { kind: 'applies', ruleID, sentence: rule.sentence };
  } catch (error) {
    return error instanceof ORPCError && error.code === 'NOT_FOUND'
      ? { kind: 'gone', ruleID }
      : { kind: 'unread', ruleID };
  }
}
