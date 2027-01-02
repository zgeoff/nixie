import { Disclosure, FormDialog, Select, TickGroup, TickRow } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { PressError } from '../../../system/act/press-error.tsx';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { PressLink } from '../../../system/links/press-link.ts';
import type { ThreadAgent } from '../../../system/modules/types.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { formatOutsideText } from '../../../system/text/format-outside-text.ts';
import type { ThreadMessage, ThreadRead } from './types.ts';

interface AddThreadAgentProps {
  readonly thread: ThreadRead['thread'];
  readonly agents: readonly ThreadAgent[];
  readonly messages: readonly ThreadMessage[];
  readonly onChanged: () => Promise<void>;
  readonly onClose: () => void;
}

// A message to share can be long, and its start tells which one it is.
const excerpt = css({ lineClamp: '2' });

export function AddThreadAgent(props: AddThreadAgentProps): ReactNode {
  const directory = useWebModules().find((module) => module.useThreadAgents !== undefined)
    ?.nav?.[0];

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
    <FormDialog
      canSubmit={agent !== undefined}
      heading="Add agent"
      isPending={add.isPending}
      onClose={props.onClose}
      onSubmit={() => {
        add.mutate();
      }}
      status={
        <>
          <PressError error={add.error}>The agent did not join.</PressError>
          <PressWait press={press} />
        </>
      }
      submitLabel={name === undefined || name === null ? 'Add agent' : `Add ${name}`}
    >
      {available.length === 0 ? (
        <>
          <p>Every available agent is already in this thread.</p>
          {directory === undefined ? null : (
            <div>
              <PressLink arrow kind="plain" label="Manage agents" size="small" to={directory.to} />
            </div>
          )}
        </>
      ) : (
        <Select
          data-dialog-focus=""
          hint="Agents see new messages and only the earlier ones you share. Joining starts no reply."
          label="Agent"
          onChange={(event) => {
            chooseAgent(event.currentTarget.value);
          }}
          value={agentID}
        >
          <option value="">Choose an agent</option>
          {available.map((choice) => (
            <option key={choice.agentID} value={choice.agentID}>
              {choice.name ?? 'Agent'}
            </option>
          ))}
        </Select>
      )}
      {available.length === 0 || messages.length === 0 ? null : (
        <Disclosure label="Share earlier messages">
          <TickGroup legend="Messages to share">
            {messages.map((message) => {
              const fileCount = message.fileIDs?.length ?? 0;

              const sender = match(message.author)
                .with({ kind: 'agent' }, (author) => names.get(author.agentID) ?? 'Agent')
                .with({ kind: 'user' }, () => 'You')
                .with({ kind: 'feature' }, () => 'nixie')
                .exhaustive();

              return (
                <TickRow
                  detail={
                    fileCount === 0
                      ? undefined
                      : `${fileCount} ${fileCount === 1 ? 'attachment' : 'attachments'}`
                  }
                  isTicked={shared.has(message.messageID)}
                  key={message.messageID}
                  label={
                    <span className={excerpt}>
                      <strong>{sender}</strong> {formatOutsideText(message.text ?? '')}
                    </span>
                  }
                  onTick={(isTicked) => {
                    setShared((current) => {
                      const next = new Set(current);

                      if (isTicked) {
                        next.add(message.messageID);
                      } else {
                        next.delete(message.messageID);
                      }

                      return next;
                    });
                  }}
                />
              );
            })}
          </TickGroup>
        </Disclosure>
      )}
    </FormDialog>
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
