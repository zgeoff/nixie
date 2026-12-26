import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { isForgottenDraft } from './is-forgotten-draft.ts';
import { PromptHistory } from './prompt-history.tsx';
import { SavedNote } from './saved-note.tsx';
import { TextSection } from './text-section.tsx';
import type { TextDraft } from './types.ts';

// Who the assistant is, in your words. nixie comes with none.
export function PersonaSection(): ReactNode {
  const nixie = useNixieClient();
  const [draft, setDraft] = useState<TextDraft | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const read = useQuery(buildOperationQuery(nixie, 'instructions.read', { prompt: 'persona' }));
  const persona = read.data === undefined || 'parts' in read.data ? null : read.data;

  const history = useQuery({
    ...buildOperationQuery(nixie, 'instructions.versions', { prompt: 'persona' }),
    enabled: false,
  });

  if (
    persona !== null &&
    draft !== null &&
    isForgottenDraft(draft, {
      version: persona.version,
      words: persona.text,
      versions: history.isError ? [] : history.data?.versions,
    })
  ) {
    setDraft(null);
  }

  return (
    <article aria-label="Persona" className={pageStyles.stack}>
      <h2 className={pageStyles.heading}>Persona</h2>
      <p className={pageStyles.muted}>
        Who the assistant is and how it talks. The conversation starts with it, and so does each
        task that you give it to.
      </p>
      {read.isError ? (
        <p role="alert">The persona did not load. {describeRequestError(read.error)}</p>
      ) : null}
      {persona === null ? null : (
        <>
          <TextSection
            canReset={false}
            draft={draft}
            name="Persona"
            onDraft={setDraft}
            onSaved={setSaved}
            prompt="persona"
            text={{ part: null, label: 'Persona', builtIn: null, yours: persona.text, values: [] }}
            version={persona.version}
          />
          <SavedNote version={saved} />
          <PromptHistory
            isEditing={() => draft !== null}
            onUse={(change, source) => {
              setDraft({
                source,
                text: change.after,
                start: change.after,
                base: persona.version,
                yours: persona.text,
              });
            }}
            prompt="persona"
          />
        </>
      )}
    </article>
  );
}
