import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { formatCardTitle } from '../../system/questions/format-card-title.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

// The title of each open approval's card, by the approval's short ID.
export function useApprovalTitles(): ReadonlyMap<string, string> {
  const nixie = useNixieClient();
  const modules = useWebModules();
  const questions = useQuery(buildOperationQuery(nixie, 'kernel.questions', { state: 'open' }));

  return new Map(
    (questions.data ?? []).map((question) => {
      const description = question.description;
      const drawing = description.kind === 'drawn' ? description.value : null;

      return [question.shortID, formatCardTitle(modules, question.operation, drawing)] as const;
    }),
  );
}
