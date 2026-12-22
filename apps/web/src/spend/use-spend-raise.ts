import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { SpendRaiseInput } from '../types';
import { useNixieClient } from '../utils/use-nixie-client';

export function useSpendRaise() {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: SpendRaiseInput) => nixie.client.spend.raise(input),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: nixie.queryUtils.spend.key() });
      queryClient.invalidateQueries({ queryKey: nixie.queryUtils.nixie.key() });
      queryClient.invalidateQueries({ queryKey: nixie.queryUtils.tasks.key() });
    },
  });
}
