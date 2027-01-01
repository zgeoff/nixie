import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useCallback, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SlippedCard } from '../../system/design/slipped-card/slipped-card.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PersonaSection } from './persona-section.tsx';
import { PromptPreview } from './prompt-preview.tsx';
import { PromptSection } from './prompt-section.tsx';
import type { OnPromptPreview, PreviewDraft } from './types.ts';

// The persona first, then each prompt that says how the assistant works.
export function InstructionsPage(): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'instructions.list', {}));
  const selection = listed.data?.selection;
  const [chosenAgent, setAgent] = useState<string | null>(null);
  const [chosenThread, setThread] = useState<string | null>(null);
  const [previewRequest, setPreviewRequest] = useState(0);

  const [draft, setDraft] = useState<
    | {
        readonly editor: HTMLTextAreaElement;
        readonly agentID: string | undefined;
        readonly edit: PreviewDraft;
        readonly showSaved: boolean;
      }
    | 'saved'
    | null
  >(null);

  const isPreviewing = draft !== null;

  const agent =
    selection?.agents.find((item) => item.agentID === chosenAgent) ??
    selection?.agents.find((item) => item.agentID === selection.defaultAgentID) ??
    selection?.agents[0];

  const editing =
    draft !== null &&
    draft !== 'saved' &&
    (draft.agentID === agent?.agentID || draft.edit.prompt === 'shared')
      ? draft
      : null;

  const thread = agent?.threads.find((item) => item.threadID === chosenThread);

  const preview: OnPromptPreview = useCallback((editor, edit, agentID) => {
    if (edit !== null) {
      setPreviewRequest((count) => count + 1);
      setDraft({ editor, edit, agentID, showSaved: false });

      return;
    }

    setDraft((current) => (current !== 'saved' && current?.editor === editor ? null : current));
  }, []);

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Instructions</h1>
      {listed.data !== undefined && selection === undefined ? <PersonaSection /> : null}
      {selection !== undefined && agent === undefined ? (
        <p className={pageStyles.muted}>No agent is available to preview.</p>
      ) : null}
      {agent === undefined ? null : (
        <>
          <SlippedCard variant="panel">
            <div
              className={css({
                padding: '4',
                display: 'grid',
                gap: '3',
                minWidth: '0',
                gridTemplateColumns: 'minmax(0,1fr)',
              })}
            >
              <div
                className={css({
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'flex-end',
                  gap: '16px',
                  '& > button': { flexShrink: '0' },
                  '& label': {
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '7px',
                    flex: '1 1 13rem',
                    minWidth: '0',
                    textStyle: 'noteStrong',
                  },
                  '& select': {
                    minWidth: '0',
                    width: 'full',
                    textOverflow: 'ellipsis',
                    textStyle: 'field',
                    backgroundColor: 'canvas',
                  },
                })}
              >
                <label>
                  Agent{' '}
                  <select
                    value={agent.agentID}
                    onChange={(event) => {
                      setAgent(event.target.value);
                      setThread(null);

                      if (editing !== null && editing.edit.prompt !== 'shared') {
                        setDraft('saved');
                      }
                    }}
                  >
                    {selection?.agents.map((item) => (
                      <option key={item.agentID} value={item.agentID}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Thread{' '}
                  <select
                    value={thread?.threadID ?? ''}
                    onChange={(event) => {
                      setThread(event.target.value || null);
                    }}
                  >
                    <option value="">No thread</option>
                    {agent.threads.map((item) => (
                      <option key={item.threadID} value={item.threadID}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <Pressable
                  kind="sky"
                  size="medium"
                  label={isPreviewing ? 'Hide preview' : 'Preview full prompt'}
                  aria-expanded={isPreviewing}
                  onClick={() => {
                    const next = isPreviewing ? null : 'saved';

                    setDraft(next);
                  }}
                  type="button"
                />
              </div>
              <p className={pageStyles.muted}>
                Choose a thread for the preview only. Your edits apply across threads.
              </p>
            </div>
          </SlippedCard>
          {isPreviewing ? (
            <PromptPreview
              input={{
                agentID: agent.agentID,
                ...(thread === undefined ? {} : { threadID: thread.threadID }),
                ...(editing === null || editing.showSaved ? {} : { draft: editing.edit }),
              }}
              agentName={agent.name}
              threadName={thread?.name}
              hasEditor={editing !== null}
              previewRequest={previewRequest}
              onCompare={() => {
                if (editing !== null) {
                  setDraft({ ...editing, showSaved: !editing.showSaved });
                }
              }}
              onBack={() => {
                setDraft(null);
                editing?.editor.focus();
              }}
            />
          ) : null}
          {selection?.agents.flatMap((item) =>
            (['persona', 'instructions'] as const).map((field) => (
              <PersonaSection
                key={`${field}:${item.agentID}`}
                agentID={item.agentID}
                agentName={item.name}
                hidden={item.agentID !== agent.agentID}
                field={field}
                onPreview={preview}
              />
            )),
          )}
        </>
      )}
      {listed.isPending ? <p className={pageStyles.muted}>Loading the prompts…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The prompts did not load. {describeRequestError(listed.error)}{' '}
          <Pressable
            label="Load them again"
            size="small"
            kind="plain"
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          />
        </p>
      ) : null}
      {(listed.data?.prompts ?? []).map((prompt) => (
        <PromptSection
          isHere={prompt.isHere}
          key={prompt.prompt}
          onPreview={agent !== undefined && prompt.prompt === 'shared' ? preview : undefined}
          prompt={prompt.prompt}
        />
      ))}
    </main>
  );
}
