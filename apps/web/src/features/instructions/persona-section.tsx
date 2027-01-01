import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { isForgottenDraft } from './is-forgotten-draft.ts';
import { PromptHistory } from './prompt-history.tsx';
import { SavedNote } from './saved-note.tsx';
import { TextSection } from './text-section.tsx';
import type { OnPromptPreview, TextDraft } from './types.ts';

interface PersonaSectionProps {
  readonly agentID?: string | undefined;
  readonly field?: 'persona' | 'instructions';
  readonly onPreview?: OnPromptPreview | undefined;
}

// Who the assistant is, in your words. nixie comes with none.
export function PersonaSection(props: PersonaSectionProps): ReactNode {
  const nixie = useNixieClient();
  const prompt = props.field ?? 'persona';
  const name = prompt === 'persona' ? 'Persona' : 'Agent instructions';
  const input = { prompt, ...(props.agentID === undefined ? {} : { agentID: props.agentID }) };
  const [draft, setDraft] = useState<TextDraft | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const read = useQuery(buildOperationQuery(nixie, 'instructions.read', input));
  const persona = read.data === undefined || 'parts' in read.data ? null : read.data;

  const history = useQuery({
    ...buildOperationQuery(nixie, 'instructions.versions', input),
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
    <article
      aria-label={name}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        minWidth: '0',
        gap: '16px',
        paddingBlock: '20px',
        borderTopWidth: '1px',
        borderColor: 'border.hairline',
      })}
    >
      <h2 className={css({ textStyle: 'panelTitle' })}>{name}</h2>
      {read.isError ? (
        <p role="alert">
          {name} did not load. {describeRequestError(read.error)}
        </p>
      ) : null}
      {persona === null ? null : (
        <>
          <TextSection
            agentID={props.agentID}
            canReset={
              props.agentID !== undefined && persona.version !== null && persona.text !== ''
            }
            draft={draft}
            name={name}
            onPreview={props.onPreview}
            onDraft={setDraft}
            onSaved={setSaved}
            prompt={prompt}
            text={{ part: null, label: name, builtIn: null, yours: persona.text, values: [] }}
            version={persona.version}
          />
          <SavedNote version={saved} />
          <PromptHistory
            agentID={props.agentID}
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
            prompt={prompt}
          />
        </>
      )}
    </article>
  );
}
