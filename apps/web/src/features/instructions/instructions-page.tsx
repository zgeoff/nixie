import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PersonaSection } from './persona-section.tsx';
import { PromptSection } from './prompt-section.tsx';

// The persona first, then each prompt that says how the assistant works.
export function InstructionsPage(): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'instructions.list', {}));

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Instructions</h1>
      <PersonaSection />
      {listed.isPending ? <p className={pageStyles.muted}>Loading the prompts…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The prompts did not load. {describeRequestError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {(listed.data?.prompts ?? []).map((prompt) => (
        <PromptSection isHere={prompt.isHere} key={prompt.prompt} prompt={prompt.prompt} />
      ))}
    </main>
  );
}
