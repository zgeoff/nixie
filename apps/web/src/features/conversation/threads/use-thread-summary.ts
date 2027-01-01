import { useQuery } from '@tanstack/react-query';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';

// The server can resolve either a public thread ID or a participant's inbox ID. Don't
// retain history when only a link to a thread outside the recent list is needed.
export function useThreadSummary(id: string, enabled = true) {
  const nixie = useNixieClient();

  return useQuery({
    enabled,
    queryKey: [...buildOperationKey('conversation.read-thread'), 'summary', id],
    queryFn: async (context) => {
      const page = await runRead(
        nixie,
        'conversation.read-thread',
        { threadID: id },
        { signal: context.signal },
      );

      return page.thread;
    },
    gcTime: 0,
  });
}
