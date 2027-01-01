import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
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
  const [isPreviewing, setPreviewing] = useState(false);

  const [draft, setDraft] = useState<{
    readonly agentID: string;
    readonly edit: PreviewDraft;
  } | null>(null);

  const agent =
    selection?.agents.find((item) => item.agentID === chosenAgent) ??
    selection?.agents.find((item) => item.agentID === selection.defaultAgentID) ??
    selection?.agents[0];

  const thread = agent?.threads.find((item) => item.threadID === chosenThread);

  const preview: OnPromptPreview = (edit, action) => {
    if (agent === undefined) {
      return;
    }

    if (action === 'show') {
      setDraft({ agentID: agent.agentID, edit });
      setPreviewing(true);
    } else {
      setDraft((current) =>
        current?.edit.prompt === edit.prompt &&
        current.edit.part === edit.part &&
        (current.agentID === agent.agentID || edit.prompt === 'shared')
          ? null
          : current,
      );
    }
  };

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Instructions</h1>
      {selection === undefined ? <PersonaSection /> : null}
      {agent === undefined ? null : (
        <>
          <div
            className={css({
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'flex-end',
              gap: '16px',
              paddingBlock: '10px',
              '& label': {
                display: 'flex',
                flexDirection: 'column',
                gap: '7px',
                flex: '1 1 13rem',
                minWidth: '0',
                textStyle: 'noteStrong',
              },
              '& select': { minWidth: '0', maxWidth: 'full', textStyle: 'field' },
            })}
          >
            <label>
              Agent{' '}
              <select
                value={agent.agentID}
                onChange={(event) => {
                  setAgent(event.target.value);
                  setThread(null);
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
                setPreviewing(!isPreviewing);
              }}
              type="button"
            />
          </div>
          {isPreviewing ? (
            <PromptPreview
              input={{
                agentID: agent.agentID,
                ...(thread === undefined ? {} : { threadID: thread.threadID }),
                ...(draft === null ||
                (draft.agentID !== agent.agentID && draft.edit.prompt !== 'shared')
                  ? {}
                  : { draft: draft.edit }),
              }}
              onClearDraft={() => {
                setDraft(null);
              }}
            />
          ) : null}
          <PersonaSection
            agentID={agent.agentID}
            key={`persona:${agent.agentID}`}
            onPreview={preview}
          />
          <PersonaSection
            agentID={agent.agentID}
            field="instructions"
            key={`instructions:${agent.agentID}`}
            onPreview={preview}
          />
        </>
      )}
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
