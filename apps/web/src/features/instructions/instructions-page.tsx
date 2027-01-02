import type { OutputOf } from '@heynixie/contract';
import {
  Empty,
  FieldGrid,
  Loading,
  Page,
  PageHeader,
  Pressable,
  Select,
  Stack,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useCallback, useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PersonaSection } from './persona-section.tsx';
import { PromptPreview } from './prompt-preview.tsx';
import { PromptSection } from './prompt-section.tsx';
import type { PreviewEdit, PreviewJoin } from './types.ts';

interface InstructionsPageProps {
  readonly agentID?: string | undefined;
  readonly onAgentChange?: (agentID: string) => void;
}

interface OpenEdit {
  readonly editor: HTMLTextAreaElement;
  readonly edit: PreviewEdit;
}

// What every agent and one agent are told, beside the whole prompt that it makes.
export function InstructionsPage(props: InstructionsPageProps): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'instructions.list', {}));
  const selection = listed.data?.selection;
  const [localAgent, setAgent] = useState<string>();
  const chosenAgent = props.agentID ?? localAgent;
  const [chosenThread, setThread] = useState<string | null>(null);
  const [previewRequest, setPreviewRequest] = useState(0);

  // the one you typed in last at the end
  const [edits, setEdits] = useState<readonly OpenEdit[]>([]);

  const [isPreviewing, setPreviewing] = useState(
    () => globalThis.matchMedia('(min-width: 64rem)').matches,
  );

  const agent =
    chosenAgent === undefined
      ? (selection?.agents.find((item) => item.agentID === selection.defaultAgentID) ??
        selection?.agents[0])
      : selection?.agents.find((item) => item.agentID === chosenAgent);

  const thread = agent?.threads.find((item) => item.threadID === chosenThread);

  const editing = edits.findLast(
    (item) => item.edit.agentID === undefined || item.edit.agentID === agent?.agentID,
  );

  const onEdit = useCallback((editor: HTMLTextAreaElement, edit: PreviewEdit | null) => {
    setEdits((open) => [
      ...open.filter((item) => item.editor !== editor),
      ...(edit === null ? [] : [{ editor, edit }]),
    ]);
  }, []);

  const openPreview = (): void => {
    setPreviewRequest((count) => count + 1);
    setPreviewing(true);
  };

  const preview: PreviewJoin = { isShown: isPreviewing, onEdit, onOpen: openPreview };
  const hasPreview = agent !== undefined && isPreviewing;

  const agentTexts =
    agent === undefined
      ? null
      : selection?.agents.flatMap((item) =>
          (['persona', 'instructions'] as const).map((field) => (
            <PersonaSection
              agentID={item.agentID}
              agentName={item.name}
              field={field}
              hidden={item.agentID !== agent.agentID}
              key={`${field}:${item.agentID}`}
              preview={preview}
            />
          )),
        );

  const ownTexts = listed.data !== undefined && selection === undefined ? <PersonaSection /> : null;
  const prompts = listed.data?.prompts ?? [];
  const hasShared = prompts.some((prompt) => isLeadPrompt(prompt));

  return (
    <Page width={hasPreview ? 'split' : 'wide'}>
      <PageHeader
        actions={
          agent === undefined ? null : (
            <Pressable
              aria-expanded={isPreviewing}
              kind="plain"
              label={isPreviewing ? 'Hide preview' : 'Preview full prompt'}
              onClick={() => {
                if (isPreviewing) {
                  setPreviewing(false);
                } else {
                  openPreview();
                }
              }}
              size="medium"
            />
          )
        }
        title="Instructions"
      />
      {listed.isPending ? <Loading>Loading the prompts…</Loading> : null}
      <ReadProblem read={listed}>The prompts did not load.</ReadProblem>
      {selection?.agents.length === 0 ? <Empty>No agent is available to preview.</Empty> : null}
      {selection === undefined || selection.agents.length === 0 ? null : (
        <FieldGrid>
          <Select
            error={
              agent === undefined ? 'This agent is unavailable. Choose another agent.' : undefined
            }
            label="Agent"
            missingOption={
              agent === undefined ? { value: '', label: 'Choose an agent' } : undefined
            }
            onChange={(event) => {
              (props.onAgentChange ?? setAgent)(event.target.value);
              setThread(null);
            }}
            value={agent?.agentID ?? ''}
          >
            {selection.agents.map((item) => (
              <option key={item.agentID} value={item.agentID}>
                {item.name}
              </option>
            ))}
          </Select>
          {agent === undefined ? null : (
            <Select
              hint="The thread changes only the preview."
              label="Thread"
              onChange={(event) => {
                setThread(event.target.value || null);
              }}
              value={thread?.threadID ?? ''}
            >
              <option value="">No thread</option>
              {agent.threads.map((item) => (
                <option key={item.threadID} value={item.threadID}>
                  {item.name}
                </option>
              ))}
            </Select>
          )}
        </FieldGrid>
      )}
      <div
        className={css({
          display: 'grid',
          gap: '6',
          alignItems: 'start',
          gridTemplateColumns: 'minmax(0,1fr)',
          '&[data-preview=true]': { lg: { gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)' } },
        })}
        data-preview={hasPreview}
      >
        {hasPreview ? (
          <div
            className={css({
              minWidth: '0',
              lg: {
                position: 'sticky',
                top: '4',
                gridColumn: '2',
                gridRow: '1',
                margin: '-2',
                maxHeight: 'calc(100dvh - 8rem)',
                overflowY: 'auto',
                padding: '2',
              },
            })}
          >
            <PromptPreview
              agentID={agent.agentID}
              agentName={agent.name}
              edit={editing?.edit ?? null}
              onBack={() => {
                setPreviewing(false);
                editing?.editor.focus();
              }}
              previewRequest={previewRequest}
              threadID={thread?.threadID}
              threadName={thread?.name}
            />
          </div>
        ) : null}
        <Stack gap="loose">
          {hasShared ? null : (agentTexts ?? ownTexts)}
          {prompts
            .toSorted((left, right) => Number(isLeadPrompt(right)) - Number(isLeadPrompt(left)))
            .map((prompt) => (
              <PromptSection
                afterLayout={isLeadPrompt(prompt) ? (agentTexts ?? ownTexts) : undefined}
                isHere={prompt.isHere}
                key={prompt.prompt}
                preview={agent !== undefined && prompt.prompt === 'shared' ? preview : undefined}
                prompt={prompt.prompt}
              />
            ))}
        </Stack>
      </div>
    </Page>
  );
}

type ListedPrompt = OutputOf<'instructions.list'>['prompts'][number];

// Whether the prompt's layout puts the texts of every agent together, so that you read it first.
function isLeadPrompt(prompt: ListedPrompt): boolean {
  return prompt.prompt === 'shared' && prompt.isHere;
}
