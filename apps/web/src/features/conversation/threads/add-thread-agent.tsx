import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../../styled-system/css';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { Disclosure } from '../../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import type { ThreadAgent } from '../../../system/modules/types.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { formatOutsideText } from '../../../system/text/format-outside-text.ts';
import type { ThreadMessage, ThreadRead } from './types.ts';

interface AddThreadAgentProps {
  readonly thread: ThreadRead['thread'];
  readonly agents: readonly ThreadAgent[];
  readonly messages: readonly ThreadMessage[];
  readonly onChanged: () => Promise<void>;
  readonly onClose: () => void;
}

const shareList = css({ maxHeight: '40', overflowY: 'auto' });
const excerpt = css({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });

export function AddThreadAgent(props: AddThreadAgentProps): ReactNode {
  const directory = useWebModules().find((module) => module.useThreadAgents !== undefined)
    ?.nav?.[0];

  const agentSelect = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    agentSelect.current?.focus();
  }, []);

  const [agentID, setAgentID] = useState('');
  const [shared, setShared] = useState<ReadonlySet<string>>(new Set());

  const participants = new Set(props.thread.participants.map((member) => member.agentID));

  const available = props.agents.filter(
    (agent) => agent.state === 'active' && !participants.has(agent.agentID),
  );

  const agent = available.find((choice) => choice.agentID === agentID);
  const name = agent?.name;

  const chooseAgent = (nextID: string) => {
    setAgentID(nextID);
    setShared(new Set());
  };

  if (agentID !== '' && agent === undefined) {
    chooseAgent('');
  }

  const messages = props.messages.filter(
    (message) => message.text !== null && !isNoticeForYou(message),
  );

  const names = new Map(props.agents.map((choice) => [choice.agentID, choice.name]));

  const press = usePress('conversation.add-agent', props.thread.membershipVersion);

  const add = useMutation({
    mutationFn: () => {
      const share = messages.filter((message) => shared.has(message.messageID));

      return runOperation(press, {
        threadID: props.thread.threadID,
        agentID,
        ...(share.length === 0 ? {} : { share: share.map((message) => message.messageID) }),
      });
    },
    onSuccess: async () => {
      await props.onChanged();

      props.onClose();
    },
    onError: props.onChanged,
  });

  return (
    <form
      aria-label="Add agent"
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr)',
        width: 'full',
        gap: '3',
        backgroundColor: 'surface',
        padding: '3',
        borderRadius: 'panelField',
      })}
      onSubmit={(event) => {
        event.preventDefault();

        if (agent !== undefined && !add.isPending) {
          add.mutate();
        }
      }}
    >
      {available.length === 0 ? (
        <>
          <p>Every available agent is already in this thread.</p>
          {directory === undefined ? null : (
            <Link className={pageStyles.sectionLink} to={directory.to}>
              Manage agents
            </Link>
          )}
        </>
      ) : (
        <>
          <label className={pageStyles.field}>
            Agent
            <select
              ref={agentSelect}
              value={agentID}
              onChange={(event) => {
                chooseAgent(event.currentTarget.value);
              }}
            >
              <option value="">Choose an agent</option>
              {available.map((choice) => (
                <option key={choice.agentID} value={choice.agentID}>
                  {choice.name ?? 'Agent'}
                </option>
              ))}
            </select>
          </label>
          <p className={pageStyles.muted}>
            They’ll see new messages and only the earlier ones you choose. Joining won’t start a
            reply.
          </p>
          {messages.length === 0 ? null : (
            <Disclosure label="Share earlier messages">
              <div className={shareList}>
                {messages.map((message) => {
                  const fileCount = message.fileIDs?.length ?? 0;

                  const sender = match(message.author)
                    .with({ kind: 'agent' }, (author) => names.get(author.agentID) ?? 'Agent')
                    .with({ kind: 'user' }, () => 'You')
                    .with({ kind: 'feature' }, () => 'nixie')
                    .exhaustive();

                  return (
                    <label className={pageStyles.check} key={message.messageID}>
                      <input
                        checked={shared.has(message.messageID)}
                        type="checkbox"
                        onChange={(event) => {
                          const checked = event.currentTarget.checked;

                          setShared((current) => {
                            const next = new Set(current);

                            if (checked) {
                              next.add(message.messageID);
                            } else {
                              next.delete(message.messageID);
                            }

                            return next;
                          });
                        }}
                      />
                      <span className={excerpt}>
                        <strong>{sender}</strong> {formatOutsideText(message.text ?? '')}
                      </span>
                      {fileCount === 0 ? null : (
                        <span>{fileCount === 1 ? '1 attachment' : `${fileCount} attachments`}</span>
                      )}
                    </label>
                  );
                })}
              </div>
            </Disclosure>
          )}
        </>
      )}
      <div className={pageStyles.actions}>
        {available.length === 0 ? null : (
          <Pressable
            kind="sky"
            size="medium"
            label={name === undefined || name === null ? 'Add agent' : `Add ${name}`}
            disabled={agent === undefined || add.isPending}
            type="submit"
          />
        )}
        <Pressable
          kind="plain"
          size="medium"
          label="Cancel"
          disabled={add.isPending}
          onClick={props.onClose}
        />
      </div>
      {add.isError ? (
        <p role="alert">{describePressError('The agent did not join.', add.error)}</p>
      ) : null}
      <PressWait press={press} />
    </form>
  );
}

// Whether nixie wrote it to you alone, such as that the agents reached the wake limit.
function isNoticeForYou(message: ThreadMessage): boolean {
  return (
    message.author.kind === 'feature' &&
    message.author.feature === 'conversation' &&
    message.recipientMembershipIDs.length === 0
  );
}
