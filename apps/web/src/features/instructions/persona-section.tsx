import { Badge, Loading, Section } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useLayoutEffect, useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { isForgottenDraft } from './is-forgotten-draft.ts';
import { PromptHistory } from './prompt-history.tsx';
import { TextSection } from './text-section.tsx';
import type { PreviewJoin, TextDraft } from './types.ts';

interface PersonaSectionProps {
  readonly agentName?: string;
  readonly hidden?: boolean;
  readonly agentID?: string | undefined;
  readonly field?: 'persona' | 'instructions';
  readonly preview?: PreviewJoin | undefined;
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
    <div hidden={props.hidden}>
      <Section
        detail={
          props.agentName === undefined ? null : <Badge tone="plain">Only {props.agentName}</Badge>
        }
        title={name}
      >
        {read.isPending ? <Loading>Loading…</Loading> : null}
        <ReadProblem read={read}>{`${name} did not load.`}</ReadProblem>
        {persona === null ? null : (
          <>
            <TextSection
              agentID={props.agentID}
              canReset={
                props.agentID !== undefined && persona.version !== null && persona.text !== ''
              }
              draft={draft}
              name={name}
              onDraft={setDraft}
              onSaved={setSaved}
              preview={props.preview}
              prompt={prompt}
              saved={saved}
              text={{ part: null, label: name, builtIn: null, yours: persona.text, values: [] }}
              version={persona.version}
            />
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
      </Section>
    </div>
  );
}
