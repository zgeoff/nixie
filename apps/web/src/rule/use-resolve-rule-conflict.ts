import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeRuleError } from './describe-rule-error';

export type ConflictChoice = 'nixie' | 'repo';

interface ConflictRequest {
  readonly ruleID: string;
  readonly keep: ConflictChoice;
}

export interface ResolvedRule {
  readonly ruleID: string;
  readonly sentence: string | null;
}

export interface RuleConflictResolver {
  readonly resolve: (ruleID: string, keep: ConflictChoice) => void;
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

      const rule = await nixie.client.rules.readRule({ ruleID: choice.ruleID }).catch(() => null);

      return { ruleID: choice.ruleID, sentence: rule?.sentence ?? null };
    },
    onSuccess: (rule) => {
      setResolved((earlier) => [...earlier.filter((entry) => entry.ruleID !== rule.ruleID), rule]);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: nixie.queryUtils.rules.listConflicts.key() }),
  });

  return {
    resolve: (ruleID, keep) => {
      mutation.mutate({ ruleID, keep });
    },
    isPending: mutation.isPending,
    resolved,
    message: mutation.isError ? (describeRuleError(mutation.error)[0] ?? null) : null,
  };
}
