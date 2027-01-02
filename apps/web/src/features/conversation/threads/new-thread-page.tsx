import {
  ErrorNote,
  FieldGrid,
  Inline,
  Loading,
  Note,
  Page,
  PageHeader,
  Pressable,
  ReadFailure,
  Select,
  SlippedCard,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { ThreadModelPicker } from '../../../system/modules/thread-model-picker.tsx';
import type { ThreadAgent, ThreadAgentsRead } from '../../../system/modules/types.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { UnsentItem } from '../../../system/unsent/unsent-item.tsx';
import { useUnsentMessages } from '../../../system/unsent/use-unsent-messages.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { Composer } from '../composer/composer.tsx';
import type { Draft } from '../composer/types.ts';
import { buildThreadPath } from './build-thread-path.ts';
import { ThreadsLink } from './threads-link.tsx';
import type { NewThreadChoices } from './types.ts';
import { useThreadAgents } from './use-thread-agents.ts';
import { useThreadDraft } from './use-thread-draft.ts';

// Stands the box for the first message a fifth of the way down, with its menu opening below it.
const start = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  paddingBlockStart: 'clamp(1rem, 18dvh, 14rem)',
  '& form details > summary + div': { bottom: 'auto', top: 'calc(100% + token(spacing.4))' },
});

interface OpeningThread {
  readonly draft: Draft;
  readonly choices: NewThreadChoices;
}

export function NewThreadPage(): ReactNode {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listed = useThreadAgents();
  const hasAgentList = useWebModules().some((module) => module.useThreadAgents !== undefined);
  const agents = listed.agents?.filter((agent) => agent.state === 'active');
  const defaultAgent = agents?.find((agent) => agent.agentID === listed.defaultAgentID);
  const hasNoDefault = listed.defaultAgentID !== undefined && defaultAgent === undefined;
  const unsent = useUnsentMessages();
  const draft = useThreadDraft('new-thread');
  const [opening, setOpening] = useState<OpeningThread | null>(null);
  const active = opening?.choices ?? draft.newThreadChoices;
  const agentID = active.agentID;
  const model = active.model;
  const [isModelAvailable, setModelAvailable] = useState(false);

  const selected =
    agentID === '' ? defaultAgent : agents?.find((agent) => agent.agentID === agentID);

  const needsAgent = agentID === '' ? hasNoDefault : selected === undefined;
  const hasNoAgents = agents?.length === 0;
  const isEmpty = draft.draft.files.length === 0 && draft.draft.text.trim() === '';

  const [seenPosts] = useState(
    () =>
      new Set(
        unsent.entries
          .filter((entry) => entry.state === 'sent')
          .map((entry) => entry.message.clientActionID),
      ),
  );

  const entries = unsent.entries.filter(
    (entry) =>
      entry.message.operation === 'conversation.create-thread' &&
      !seenPosts.has(entry.message.clientActionID),
  );

  const posted = entries.findLast((entry) => entry.state === 'sent');
  const openedThreadID = pickField(posted?.value, 'threadID');
  const outgoing = entries.length === 1 ? entries[0] : undefined;

  const starting =
    opening !== null &&
    outgoing !== undefined &&
    (outgoing.state === 'sending' ||
      outgoing.state === 'sent' ||
      (outgoing.state === 'waiting' &&
        outgoing.message.retryAtMs === null &&
        outgoing.message.failures === 0));

  if (opening !== null && !starting) {
    setOpening(null);
  }

  useEffect(() => {
    if (typeof openedThreadID === 'string') {
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('conversation.list') });
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('conversation.find') });
      void navigate({ to: buildThreadPath(openedThreadID), replace: true });
    }
  }, [navigate, openedThreadID, queryClient]);

  return (
    <Page width="narrow">
      <div className={start}>
        <ThreadsLink />
        <PageHeader title="New thread" />
        {entries.length > 0 && !starting ? (
          entries.map((entry) => {
            const recipient = entry.message.fields?.['agentID'];
            const agent = listed.agents?.find((candidate) => candidate.agentID === recipient);
            const chosenModel = entry.message.fields?.['model'];
            const name = agent === undefined ? recipient : formatAgent(agent);

            return (
              <SlippedCard key={entry.message.clientActionID} variant="panel">
                <div className={css({ padding: '4' })}>
                  <Note>
                    To {typeof name === 'string' && name !== '' ? name : 'Default agent'}
                    {typeof chosenModel === 'string' && chosenModel !== ''
                      ? ` using ${chosenModel}`
                      : null}
                  </Note>
                  <ol>
                    <UnsentItem entry={entry} onSend={unsent.send} onDiscard={unsent.discard} />
                  </ol>
                </div>
              </SlippedCard>
            );
          })
        ) : (
          <>
            <fieldset className={css({ display: 'contents' })} disabled={starting} inert={starting}>
              <Composer
                draft={opening?.draft ?? draft.draft}
                isSendDisabled={
                  starting ||
                  isEmpty ||
                  hasNoAgents ||
                  needsAgent ||
                  (model !== '' && !isModelAvailable)
                }
                onDraftChange={draft.updateDraft}
                onSend={(message) => {
                  setOpening({ draft: draft.draft, choices: draft.newThreadChoices });

                  unsent.add({
                    ...message,
                    operation: 'conversation.create-thread',
                    about: null,
                    fields: { agentID, model },
                  });

                  draft.updateNewThreadChoices({ agentID: '', model: '' });
                }}
                sendLabel="Start thread"
              />
              <FieldGrid>
                {hasAgentList ? (
                  <Select
                    disabled={hasNoAgents}
                    label="Agent"
                    labelPlacement="side"
                    missingOption={
                      needsAgent && agentID !== ''
                        ? { label: 'Unavailable agent', value: agentID }
                        : undefined
                    }
                    onChange={(event) => {
                      draft.updateNewThreadChoices({
                        agentID: event.currentTarget.value,
                        model: '',
                      });
                    }}
                    value={agentID}
                  >
                    <option value="" disabled={hasNoDefault}>
                      {hasNoDefault ? 'Choose an agent' : formatDefaultAgent(defaultAgent)}
                    </option>
                    {agents?.map((agent) => (
                      <option value={agent.agentID} key={agent.agentID}>
                        {formatAgent(agent)}
                      </option>
                    ))}
                  </Select>
                ) : null}
                {needsAgent || hasNoAgents ? null : (
                  <ThreadModelPicker
                    agentID={agentID === '' ? undefined : agentID}
                    emptyLabel={
                      selected?.model === undefined || selected.model === null
                        ? 'Agent’s default'
                        : `${selected.model} (default)`
                    }
                    model={model}
                    onAvailabilityChange={setModelAvailable}
                    onChange={(choice) => {
                      draft.updateNewThreadChoices({ agentID, model: choice });
                    }}
                  />
                )}
              </FieldGrid>
              {hasAgentList ? (
                <AgentNotice listed={listed} hasNoAgents={hasNoAgents} needsAgent={needsAgent} />
              ) : null}
            </fieldset>
            {starting ? (
              <Inline>
                <Note role="status">
                  Sending…
                  {outgoing.isStored ? null : ' Keep this page open until it sends.'}
                </Note>
                {outgoing.state === 'waiting' ? (
                  <Pressable
                    kind="plain"
                    label="Discard"
                    onClick={() => {
                      unsent.discard(outgoing.message.clientActionID);
                    }}
                    size="small"
                  />
                ) : null}
              </Inline>
            ) : null}
          </>
        )}
      </div>
    </Page>
  );
}

function formatAgent(agent: ThreadAgent): string {
  return agent.name ?? agent.shortID ?? agent.agentID;
}

function formatDefaultAgent(agent: ThreadAgent | undefined): string {
  return agent === undefined ? 'Default agent' : `${formatAgent(agent)} (default)`;
}

interface AgentNoticeProps {
  readonly listed: ThreadAgentsRead;
  readonly hasNoAgents: boolean;
  readonly needsAgent: boolean;
}

function AgentNotice(props: AgentNoticeProps): ReactNode {
  const listed = props.listed;

  if (listed.isError) {
    return (
      <ReadFailure onRetry={listed.refetch} size="inline">
        The agents did not load.
      </ReadFailure>
    );
  }

  if (listed.agents === undefined) {
    return <Loading>Loading agents…</Loading>;
  }

  if (props.hasNoAgents) {
    return <ErrorNote>No active agents. Add one in Agents to start a thread.</ErrorNote>;
  }

  return props.needsAgent ? (
    <ErrorNote>Choose an active agent to start this thread.</ErrorNote>
  ) : null;
}
