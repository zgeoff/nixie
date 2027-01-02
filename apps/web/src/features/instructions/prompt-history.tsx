import type { OutputOf } from '@heynixie/contract';
import { Empty, List, Loading, Pressable, Row, Section } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { VersionChange } from './collect-version-changes.ts';
import type { TextDraft } from './types.ts';
import { VersionWords } from './version-words.tsx';

export interface PromptHistoryProps {
  readonly prompt: string;
  readonly agentID?: string | undefined;

  // Whether the editor of a text is open, whose words an earlier version would replace.
  readonly isEditing: (part: string | null) => boolean;

  // Puts the words of an earlier version into the editor.
  readonly onUse: (change: VersionChange, source: NonNullable<TextDraft['source']>) => void;
}

// Every version of the persona or of one prompt, newest first, with who made it and why.
export function PromptHistory(props: PromptHistoryProps): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();
  const [showEarlier, setShowEarlier] = useState(false);

  const history = useQuery(
    buildOperationQuery(nixie, 'instructions.versions', {
      prompt: props.prompt,
      ...(props.agentID === undefined ? {} : { agentID: props.agentID }),
    }),
  );

  const versions = history.data?.versions ?? [];
  const visible = showEarlier ? versions : versions.slice(-2);
  const readable = versions.filter((version) => !version.isForgotten);

  return (
    <Section
      actions={
        versions.length > 2 ? (
          <Pressable
            aria-expanded={showEarlier}
            kind="plain"
            label={showEarlier ? 'Hide earlier versions' : 'Show earlier versions'}
            onClick={() => {
              setShowEarlier(!showEarlier);
            }}
            size="small"
          />
        ) : null
      }
      level={3}
      size="group"
      title="History"
    >
      {history.isPending ? <Loading>Loading history…</Loading> : null}
      <ReadProblem read={history}>The history did not load.</ReadProblem>
      {history.data?.versions.length === 0 ? <Empty>No change yet.</Empty> : null}
      <List density="compact">
        {visible.toReversed().map((version) => (
          <HistoryRow
            agentID={props.agentID}
            before={
              readable.findLast((earlier) => earlier.version < version.version)?.version ?? null
            }
            isEditing={props.isEditing}
            key={version.version}
            madeBy={formatActor(version.actorID, actors.youID, actors.labels)}
            onUse={props.onUse}
            prompt={props.prompt}
            version={version}
          />
        ))}
      </List>
    </Section>
  );
}

interface HistoryRowProps extends PromptHistoryProps {
  readonly version: OutputOf<'instructions.versions'>['versions'][number];
  readonly madeBy: string;
  readonly before: number | null;
}

// Reads the words once you open the version, because a prompt can hold many of them.
function HistoryRow(props: HistoryRowProps): ReactNode {
  const version = props.version;
  const [isOpen, setOpen] = useState(false);

  return (
    <Row
      end={
        version.isForgotten ? null : (
          <Pressable
            aria-expanded={isOpen}
            aria-label={`${isOpen ? 'Hide' : 'Show'} what version ${version.version} changed`}
            kind="plain"
            label={isOpen ? 'Hide changes' : 'Show changes'}
            onClick={() => {
              setOpen(!isOpen);
            }}
            size="small"
          />
        )
      }
      facts={
        <>
          <p>
            <ShownTime atMs={version.atMs} />
          </p>
          {version.reason === null ? null : <p>{version.reason}</p>}
          {version.isForgotten ? <p>Its words are forgotten.</p> : null}
        </>
      }
      title={`Version ${version.version} by ${props.madeBy}`}
    >
      {isOpen && !version.isForgotten ? (
        <VersionWords
          agentID={props.agentID}
          before={props.before}
          isEditing={props.isEditing}
          onUse={(change) => {
            props.onUse(change, { version: version.version, atMs: version.atMs });
          }}
          prompt={props.prompt}
          version={version.version}
        />
      ) : null}
    </Row>
  );
}
