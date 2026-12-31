import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { css } from '../../../styled-system/css';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { ThreadModelPicker } from '../../../system/modules/thread-model-picker.tsx';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { UnsentItem } from '../../../system/unsent/unsent-item.tsx';
import { useUnsentMessages } from '../../../system/unsent/use-unsent-messages.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { Composer } from '../composer/composer.tsx';
import { buildThreadPath } from './build-thread-path.ts';
import { useThreadAgents } from './use-thread-agents.ts';
import { useThreadDraft } from './use-thread-draft.ts';

const choices = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  gap: '4',
  paddingBlock: '3',
  '& > *': { minWidth: '0', flex: '1 1 16rem' },
  '& label': { alignItems: 'stretch', flexDirection: 'column', fontFamily: 'name' },
  '& select': { minWidth: '0', fontFamily: 'words', width: '100%' },
});

export function NewThreadPage(): ReactNode {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listed = useThreadAgents();
  const agents = listed.agents ?? [];
  const unsent = useUnsentMessages();
  const draft = useThreadDraft('new-thread');
  const [agentID, setAgentID] = useState('');
  const [model, setModel] = useState('');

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

  useEffect(() => {
    if (typeof openedThreadID === 'string') {
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('conversation.list') });
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('conversation.find') });
      void navigate({ to: buildThreadPath(openedThreadID), replace: true });
    }
  }, [navigate, openedThreadID, queryClient]);

  return (
    <main className={pageStyles.page}>
      <Link className={pageStyles.link} to="/threads">
        Threads
      </Link>
      <h1 className={pageStyles.heading}>New thread</h1>
      <div className={choices}>
        <label className={pageStyles.check}>
          Agent
          <select
            value={agentID}
            onChange={(event) => {
              setAgentID(event.currentTarget.value);
              setModel('');
            }}
          >
            <option value="">Default agent</option>
            {agents
              .filter((agent) => agent.state === 'active')
              .map((agent) => (
                <option value={agent.agentID} key={agent.agentID}>
                  {agent.name ?? (agent.isOriginal ? 'nixie' : agent.agentID)}
                </option>
              ))}
          </select>
        </label>
        <ThreadModelPicker
          agentID={agentID === '' ? undefined : agentID}
          model={model}
          onChange={setModel}
        />
      </div>
      {listed.isError ? (
        <p role="alert">
          The agents did not load.{' '}
          <button className={pageStyles.link} onClick={listed.refetch} type="button">
            Load them again
          </button>
        </p>
      ) : null}
      {entries.length === 0 ? null : (
        <ol className={pageStyles.list}>
          {entries.map((entry) => (
            <UnsentItem
              entry={entry}
              key={entry.message.clientActionID}
              onSend={unsent.send}
              onDiscard={unsent.discard}
            />
          ))}
        </ol>
      )}
      <Composer
        draft={draft.draft}
        isSendDisabled={entries.length > 0}
        onDraftChange={draft.updateDraft}
        onSend={(message) => {
          unsent.add({
            ...message,
            operation: 'conversation.create-thread',
            about: null,
            fields: { agentID, model },
          });
        }}
        sendLabel="Start thread"
      />
    </main>
  );
}
