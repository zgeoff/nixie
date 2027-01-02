import { useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';

export function useAccountRefresh() {
  const queryClient = useQueryClient();
  const modules = useWebModules();

  return async () => {
    const operations = modules.flatMap((module) =>
      module.accountUse === undefined ? [] : [module.accountUse.read],
    );

    await Promise.all(
      ['models.read' as const, ...operations].map((name) =>
        queryClient.invalidateQueries({ queryKey: buildOperationKey(name) }),
      ),
    );
  };
}
