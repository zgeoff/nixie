import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../../styled-system/css';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import type { ThreadAgent } from '../../../system/modules/types.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { AddThreadAgent } from './add-thread-agent.tsx';
import { RemoveThreadAgent } from './remove-thread-agent.tsx';
import { ThreadModelControl } from './thread-model-control.tsx';
import type { Participant, ThreadMessage, ThreadRead } from './types.ts';

interface ThreadParticipantControlsProps {
  readonly thread: ThreadRead['thread'];
  readonly agents: readonly ThreadAgent[] | undefined;
  readonly hasAgentsError: boolean;
  readonly messages: readonly ThreadMessage[];
  readonly onChanged: () => Promise<void>;
  readonly onRetryAgents: () => void;
}

const row = css({
  alignItems: 'center',
  paddingBlock: '2',
  '& + li': { borderTopWidth: '1px', borderColor: 'border' },
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  textStyle: 'menuPlace',
  overflowWrap: 'anywhere',
  '& details, & select': { maxWidth: 'full', minWidth: '0' },
  '& details[open]': { width: 'full', order: '1' },
});

const controls = css({ width: 'full' });

export function ThreadParticipantControls(props: ThreadParticipantControlsProps): ReactNode {
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const participants = props.thread.participants;

  const agents = new Map(props.agents?.map((agent) => [agent.agentID, agent]));

  const isRetired = (member: Participant) => agents.get(member.agentID)?.state === 'retired';
  const running = participants.filter((member) => !isRetired(member));
  const target = participants.find((member) => member.membershipID === removing);
  const isConfirming = target !== undefined && participants.length > 1;

  return (
    <section
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: '3',
        justifyItems: 'start',
      })}
      aria-label="Participants"
    >
      <div
        className={css({
          display: 'flex',
          gap: '2',
          alignItems: 'center',
          width: 'full',
          justifyContent: 'space-between',
        })}
      >
        <h2 className={css({ textStyle: 'menuPlace' })}>Participants</h2>
        {isConfirming || adding ? null : (
          <Pressable
            kind="sky"
            size="small"
            icon="add"
            label="Add agent"
            disabled={props.agents === undefined}
            onClick={() => {
              setRemoving(null);
              setAdding(true);
            }}
          />
        )}
      </div>
      {adding && props.agents !== undefined ? (
        <AddThreadAgent
          agents={props.agents}
          messages={props.messages}
          onChanged={props.onChanged}
          onClose={() => {
            setAdding(false);
          }}
          thread={props.thread}
        />
      ) : null}
      <ul className={controls}>
        {participants.map((member) => {
          const agent = agents.get(member.agentID);
          const name = agent?.name ?? 'Agent';
          const model = member.model ?? agent?.model ?? 'Default model';

          return (
            <li className={row} key={member.membershipID}>
              <div className={css({ display: 'grid', minWidth: '0', flex: '1 1 130px' })}>
                <strong>{name}</strong>
                <span className={pageStyles.muted}>{isRetired(member) ? 'Retired' : model}</span>
              </div>
              {isRetired(member) ? null : (
                <ThreadModelControl
                  name={participants.length > 1 ? name : undefined}
                  participant={member}
                />
              )}
              {participants.length <= 1 ||
              (running.length === 1 && running[0] === member) ||
              isConfirming ||
              adding ? null : (
                <button
                  className={pageStyles.link}
                  onClick={() => {
                    setRemoving(member.membershipID);
                  }}
                  type="button"
                >
                  Remove {name}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {props.hasAgentsError ? (
        <p role="alert">
          The agents did not load.{' '}
          <button className={pageStyles.link} onClick={props.onRetryAgents} type="button">
            Load them again
          </button>
        </p>
      ) : null}
      {isConfirming ? (
        <RemoveThreadAgent
          key={target.membershipID}
          membershipVersion={props.thread.membershipVersion}
          name={agents.get(target.agentID)?.name ?? 'Agent'}
          onChanged={props.onChanged}
          onClose={() => {
            setRemoving(null);
          }}
          participant={target}
        />
      ) : null}
    </section>
  );
}
