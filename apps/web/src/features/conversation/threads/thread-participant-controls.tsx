import {
  Badge,
  List,
  ListHeading,
  Pressable,
  ReadFailure,
  Row,
  Stack,
  TextAction,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import type { ThreadAgent } from '../../../system/modules/types.ts';
import type { InboxID } from '../../../system/types.ts';
import { AddThreadAgent } from './add-thread-agent.tsx';
import { RemoveThreadAgent } from './remove-thread-agent.tsx';
import { ThreadModelControl } from './thread-model-control.tsx';
import type { Participant, ThreadMessage, ThreadRead } from './types.ts';

interface ThreadParticipantControlsProps {
  readonly thread: ThreadRead['thread'];
  readonly agents: readonly ThreadAgent[] | undefined;
  readonly hasAgentsError: boolean;

  // the agents with a turn under way
  readonly workingInboxIDs: ReadonlySet<InboxID>;
  readonly messages: readonly ThreadMessage[];
  readonly onChanged: () => Promise<void>;
  readonly onRetryAgents: () => void;
}

// The first letter of a name, in sky while the agent works
const initial = css({
  backgroundColor: 'bg.slip',
  borderColor: 'border.slip',
  borderRadius: '12px',
  borderWidth: '1.5px',
  display: 'grid',
  fontFamily: 'name',
  fontWeight: 'bold',
  height: '8',
  placeItems: 'center',
  width: '8',
  '&[data-working]': {
    backgroundColor: 'bright.sky',
    borderColor: 'border.block',
    color: 'text.onBright',
  },
});

export function ThreadParticipantControls(props: ThreadParticipantControlsProps): ReactNode {
  const addButton = useRef<HTMLButtonElement>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const participants = props.thread.participants;

  const agents = new Map(props.agents?.map((agent) => [agent.agentID, agent]));

  const isRetired = (member: Participant) => agents.get(member.agentID)?.state === 'retired';
  const running = participants.filter((member) => !isRetired(member));
  const target = participants.find((member) => member.membershipID === removing);

  return (
    <section aria-label="Participants">
      <Stack gap="tight">
        <ListHeading
          actions={
            <Pressable
              ref={addButton}
              disabled={props.agents === undefined}
              icon="add"
              kind="sky"
              label="Add agent"
              onClick={() => {
                setAdding(true);
              }}
              size="small"
            />
          }
          size="group"
          title="Who’s here"
        />
        <List density="compact">
          {participants.map((member) => {
            const agent = agents.get(member.agentID);
            const name = agent?.name ?? 'Agent';
            const isWorking = props.workingInboxIDs.has(member.inboxID);
            const isLastRunning = running.length === 1 && running[0] === member;

            return (
              <Row
                end={
                  participants.length > 1 &&
                  !isLastRunning && (
                    <TextAction
                      aria-label={`Remove ${name}`}
                      onClick={() => {
                        setRemoving(member.membershipID);
                      }}
                      size="note"
                    >
                      Remove
                    </TextAction>
                  )
                }
                facts={isWorking && 'Working'}
                key={member.membershipID}
                lead={
                  <span
                    aria-hidden="true"
                    className={initial}
                    data-working={isWorking ? '' : undefined}
                  >
                    {new Intl.Segmenter()
                      .segment(name.trim())
                      .containing(0)
                      ?.segment.toLocaleUpperCase()}
                  </span>
                }
                mark={isRetired(member) && <Badge tone="plain">Retired</Badge>}
                title={name}
              >
                {isRetired(member) ? null : (
                  <ThreadModelControl
                    defaultModel={agent?.model}
                    name={name}
                    onChanged={props.onChanged}
                    participant={member}
                  />
                )}
              </Row>
            );
          })}
        </List>
        {props.hasAgentsError ? (
          <ReadFailure onRetry={props.onRetryAgents}>The agents did not load.</ReadFailure>
        ) : null}
      </Stack>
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
      {target !== undefined && participants.length > 1 ? (
        <RemoveThreadAgent
          key={target.membershipID}
          membershipVersion={props.thread.membershipVersion}
          name={agents.get(target.agentID)?.name ?? 'Agent'}
          onChanged={props.onChanged}
          onClose={() => {
            setRemoving(null);
          }}
          participant={target}
          returnFocusTo={addButton}
        />
      ) : null}
    </section>
  );
}
