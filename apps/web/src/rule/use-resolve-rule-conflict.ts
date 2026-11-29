import { ORPCError } from '@orpc/client';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeRuleError } from './describe-rule-error';
import type { RuleConditionProps } from './rule-condition';

type ConflictChoice = 'nixie' | 'repo';

interface ShownConflict {
  readonly ruleID: string;
  readonly changeID: string;
  readonly repoHash: string | null;
}

interface ConflictRequest extends ShownConflict {
  readonly keep: ConflictChoice;
}

export type ResolvedRule =
  | {
      readonly kind: 'applies';
      readonly ruleID: string;
      readonly revision: number;
      readonly sentence: string;
      readonly condition?: RuleConditionProps['condition'] | undefined;
    }
  | { readonly kind: 'gone'; readonly ruleID: string }
  | { readonly kind: 'unread'; readonly ruleID: string };

export interface RuleConflictResolver {
  readonly resolve: (conflict: ShownConflict, keep: ConflictChoice) => void;
  readonly isPending: boolean;
  readonly resolved: readonly ResolvedRule[];
  readonly message: string | null;
}

export function useResolveRuleConflict(): RuleConflictResolver {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const [resolved, setResolved] = useState<readonly ResolvedRule[]>([]);

  const reads = useQueries({
    queries: resolved.map((entry) => ({
      ...nixie.queryUtils.rules.readRule.queryOptions({ input: { ruleID: entry.ruleID } }),
      enabled: entry.kind !== 'unread',
    })),
  });

  const mutation = useMutation({
    mutationFn: async (choice: ConflictRequest): Promise<ResolvedRule> => {
      await nixie.client.rules.resolveConflict(choice);

      try {
        const rule = await nixie.client.rules.readRule({ ruleID: choice.ruleID });

        return {
          kind: 'applies',
          ruleID: choice.ruleID,
          revision: rule.revision,
          sentence: rule.sentence,
          condition: rule.condition,
        };
      } catch (error) {
        return isNotFound(error)
          ? { kind: 'gone', ruleID: choice.ruleID }
          : { kind: 'unread', ruleID: choice.ruleID };
      }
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
    resolved: resolved.filter((entry, index) => !hasRuleChanged(entry, reads[index])),
    message: mutation.isError ? (describeRuleError(mutation.error)[0] ?? null) : null,
  };
}

function isNotFound(error: unknown): boolean {
  return error instanceof ORPCError && error.code === 'NOT_FOUND';
}

interface RuleRead {
  readonly data: { readonly revision: number } | undefined;
  readonly error: unknown;
  readonly isFetching: boolean;
}

function hasRuleChanged(entry: ResolvedRule, read: RuleRead | undefined): boolean {
  if (entry.kind === 'unread' || read === undefined || read.isFetching) {
    return false;
  }

  if (entry.kind === 'gone') {
    return read.data !== undefined && read.error === null;
  }

  if (read.data !== undefined && read.data.revision !== entry.revision) {
    return true;
  }

  return isNotFound(read.error);
}
