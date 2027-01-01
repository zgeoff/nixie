import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useLayoutEffect, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { isForgottenDraft } from './is-forgotten-draft.ts';
import { PromptHistory } from './prompt-history.tsx';
import { SavedNote } from './saved-note.tsx';
import { TextSection } from './text-section.tsx';
import type { OnPromptPreview, TextDraft } from './types.ts';

interface PersonaSectionProps {
  readonly agentName?: string;
  readonly hidden?: boolean;
  readonly agentID?: string | undefined;
  readonly field?: 'persona' | 'instructions';
  readonly onPreview?: OnPromptPreview | undefined;
}

// Who the assistant is, in your words. nixie comes with none.
export function PersonaSection(props: PersonaSectionProps): ReactNode {
  const [draft, setDraft] = useState<TextDraft | null>(null);

  if (props.hidden === true && draft === null) {
    return null;
  }

  return <PersonaText {...props} draft={draft} onDraft={setDraft} />;
}

interface PersonaTextProps extends PersonaSectionProps {
  readonly draft: TextDraft | null;
  readonly onDraft: (draft: TextDraft | null) => void;
}

// A hidden editor still needs to hear about forgotten words. Without a draft, leave no
// subscription behind so a forget can discard the old reads.
function PersonaText(props: PersonaTextProps): ReactNode {
  const nixie = useNixieClient();
  const prompt = props.field ?? 'persona';
  const name = prompt === 'persona' ? 'Persona' : 'Agent instructions';
  const input = { prompt, ...(props.agentID === undefined ? {} : { agentID: props.agentID }) };
  const setDraft = props.onDraft;
  const [saved, setSaved] = useState<number | null>(null);
  const read = useQuery(buildOperationQuery(nixie, 'instructions.read', input));
  const persona = read.data === undefined || 'parts' in read.data ? null : read.data;

  const history = useQuery({
    ...buildOperationQuery(nixie, 'instructions.versions', input),
    enabled: false,
  });

  const forgotten =
    persona !== null &&
    props.draft !== null &&
    isForgottenDraft(props.draft, {
      version: persona.version,
      words: persona.text,
      versions: history.isError ? [] : history.data?.versions,
    });

  const draft = forgotten ? null : props.draft;

  useLayoutEffect(() => {
    if (forgotten) {
      setDraft(null);
    }
  }, [forgotten, setDraft]);

  return (
    <article
      aria-label={name}
      hidden={props.hidden}
      className={css({
        display: 'flex',
        '&[hidden]': { display: 'none' },
        flexDirection: 'column',
        minWidth: '0',
        gap: '16px',
        paddingBlock: '20px',
        borderTopWidth: '1px',
        borderColor: 'border.hairline',
      })}
    >
      <div className={pageStyles.rowHeader}>
        <h2 className={css({ textStyle: 'panelTitle' })}>{name}</h2>
        {props.agentName === undefined ? null : (
          <span
            className={css({
              textStyle: 'noteStrong',
              backgroundColor: 'bg.slip',
              borderRadius: 'round',
              paddingInline: '3',
              paddingBlock: '1',
            })}
          >
            Only {props.agentName}
          </span>
        )}
      </div>
      {read.isPending ? <p className={pageStyles.muted}>Loading…</p> : null}
      {read.isError ? (
        <p role="alert">
          {name} did not load. {describeRequestError(read.error)}{' '}
          <Pressable
            type="button"
            kind="plain"
            size="small"
            label="Try again"
            onClick={() => {
              void read.refetch();
            }}
          />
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
