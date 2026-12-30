import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { reverseValues } from '../../system/utils/reverse-values.ts';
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

  const history = useQuery(
    buildOperationQuery(nixie, 'instructions.versions', {
      prompt: props.prompt,
      ...(props.agentID === undefined ? {} : { agentID: props.agentID }),
    }),
  );

  const versions = history.data?.versions ?? [];
  const readable = versions.filter((version) => !version.isForgotten);

  return (
    <section aria-label="History">
      <h3 className={pageStyles.subheading}>History</h3>
      {history.isError ? (
        <p role="alert">The history did not load. {describeRequestError(history.error)}</p>
      ) : null}
      {history.isSuccess && versions.length === 0 ? (
        <p className={pageStyles.muted}>No change yet.</p>
      ) : null}
      <ol className={pageStyles.list}>
        {reverseValues(versions).map((version) => (
          <li className={pageStyles.row} key={version.version}>
            <span className={pageStyles.muted}>
              Version {version.version} by{' '}
              {formatActor(version.actorID, actors.youID, actors.labels)} ·{' '}
              <ShownTime atMs={version.atMs} />
            </span>
            {version.reason === null ? null : <span>{version.reason}</span>}
            {version.isForgotten ? (
              <span className={pageStyles.muted}>Its words are forgotten.</span>
            ) : (
              <VersionDetails
                agentID={props.agentID}
                before={
                  readable.findLast((earlier) => earlier.version < version.version)?.version ?? null
                }
                isEditing={props.isEditing}
                onUse={(change) => {
                  props.onUse(change, { version: version.version, atMs: version.atMs });
                }}
                prompt={props.prompt}
                version={version.version}
              />
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

interface VersionDetailsProps {
  readonly prompt: string;
  readonly agentID?: string | undefined;
  readonly version: number;
  readonly before: number | null;
  readonly isEditing: (part: string | null) => boolean;
  readonly onUse: (change: VersionChange) => void;
}

// Reads the words once you open the version, because a prompt can hold many of them.
function VersionDetails(props: VersionDetailsProps): ReactNode {
  const [isOpen, setOpen] = useState(false);

  return (
    <>
      <button
        aria-expanded={isOpen}
        className={css({ cursor: 'pointer', fontSize: 'sm', justifySelf: 'start' })}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        {isOpen ? 'Hide' : 'Show'} what version {props.version} changed
      </button>
      {isOpen ? (
        <VersionWords
          agentID={props.agentID}
          before={props.before}
          isEditing={props.isEditing}
          onUse={props.onUse}
          prompt={props.prompt}
          version={props.version}
        />
      ) : null}
    </>
  );
}
