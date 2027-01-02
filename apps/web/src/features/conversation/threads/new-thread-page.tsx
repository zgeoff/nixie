import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { css } from '../../../styled-system/css';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { SlippedCard } from '../../../system/design/slipped-card/slipped-card.tsx';
import { ThreadModelPicker } from '../../../system/modules/thread-model-picker.tsx';
import type { ThreadAgent, ThreadAgentsRead } from '../../../system/modules/types.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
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

const page = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  marginInline: 'auto',
  maxWidth: '46rem',
  paddingInline: { base: '4', md: '6' },
  paddingBlockStart: 'clamp(2rem, 21dvh, 16rem)',
  paddingBlockEnd: '8',
  overflowWrap: 'anywhere',
  '& > h1': { paddingInlineStart: '3' },
  '& form details > summary + div': {
    top: 'calc(100% + token(spacing.4))',
    bottom: 'auto',
  },
});

const choices = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'start',
  columnGap: '5',
  rowGap: '1',
  paddingInline: '3',
  _phone: { paddingInline: '0' },
  '& > *': { minWidth: '0', flex: '1 1 14rem' },
  '& label': {
    display: 'grid',
    gridTemplateColumns: '3rem minmax(0, 1fr)',
    alignItems: 'center',
    gap: '2',
    color: 'text.muted',
    textStyle: 'menuGroup',
  },
  '& select': {
    width: 'full',
    fontFamily: 'words',
    fontWeight: 'normal',
    borderRadius: 'round',
    borderColor: 'transparent',
    backgroundColor: 'bg.slip',
    _hover: { borderColor: 'border.slip' },
  },
  '& button': { marginTop: '2' },
});

const pending = css({
  padding: '4',
  '& button': {
    textStyle: 'menuPlace',
    minHeight: '44px',
    paddingInline: '2',
    textDecoration: 'underline',
    textUnderlineOffset: '0.2em',
  },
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
    <main className={page}>
      <ThreadsLink />
      <h1 className={pageStyles.heading}>New thread</h1>
      {entries.length > 0 && !starting ? (
        entries.map((entry) => {
          const recipient = entry.message.fields?.['agentID'];
          const agent = listed.agents?.find((candidate) => candidate.agentID === recipient);
          const chosenModel = entry.message.fields?.['model'];
          const name = agent === undefined ? recipient : formatAgent(agent);

          return (
            <SlippedCard key={entry.message.clientActionID} variant="panel">
              <div className={pending}>
                <p className={pageStyles.muted}>
                  To {typeof name === 'string' && name !== '' ? name : 'Default agent'}
                  {typeof chosenModel === 'string' && chosenModel !== ''
                    ? ` using ${chosenModel}`
                    : null}
                </p>
                <ol className={pageStyles.list}>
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
            <div className={choices}>
              {hasAgentList ? (
                <label>
                  Agent
                  <select
                    value={agentID}
                    disabled={hasNoAgents}
                    onChange={(event) => {
                      draft.updateNewThreadChoices({
                        agentID: event.currentTarget.value,
                        model: '',
                      });
                    }}
                  >
                    <option value="" disabled={hasNoDefault}>
                      {hasNoDefault ? 'Choose an agent' : formatDefaultAgent(defaultAgent)}
                    </option>
                    {needsAgent && agentID !== '' ? (
                      <option disabled value={agentID}>
                        Unavailable agent
                      </option>
                    ) : null}
                    {agents?.map((agent) => (
                      <option value={agent.agentID} key={agent.agentID}>
                        {formatAgent(agent)}
                      </option>
                    ))}
                  </select>
                </label>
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
            </div>
            {hasAgentList ? (
              <AgentNotice listed={listed} hasNoAgents={hasNoAgents} needsAgent={needsAgent} />
            ) : null}
          </fieldset>
          {starting ? (
            <div role="status" className={pageStyles.muted}>
              Sending…
              {outgoing.isStored ? null : ' Keep this page open until it sends.'}
              {outgoing.state === 'waiting' ? (
                <button
                  type="button"
                  className={pageStyles.button}
                  onClick={() => {
                    unsent.discard(outgoing.message.clientActionID);
                  }}
                >
                  Discard
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </main>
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
      <p role="alert">
        The agents did not load.{' '}
        <button className={pageStyles.link} onClick={listed.refetch} type="button">
          Load them again
        </button>
      </p>
    );
  }

  if (listed.agents === undefined) {
    return (
      <p className={pageStyles.muted} role="status">
        Loading agents…
      </p>
    );
  }

  if (props.hasNoAgents) {
    return <p role="alert">No active agents. Add an agent in Agents to start a thread.</p>;
  }

  return props.needsAgent ? <p role="alert">Choose an active agent to start this thread.</p> : null;
}
