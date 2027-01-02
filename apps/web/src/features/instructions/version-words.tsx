import type { OutputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { VersionChange } from './collect-version-changes.ts';
import { collectVersionChanges } from './collect-version-changes.ts';
import { listShownTexts } from './list-shown-texts.ts';
import { TextDifference } from './text-difference.tsx';
import type { ShownText } from './types.ts';

export interface VersionWordsProps {
  readonly prompt: string;
  readonly agentID?: string | undefined;
  readonly version: number;

  // the version before it that still has its words, or null for the first
  readonly before: number | null;
  readonly isEditing: (part: string | null) => boolean;
  readonly onUse: (change: VersionChange) => void;
}

// The words that one version changed, each with a way back to them.
export function VersionWords(props: VersionWordsProps): ReactNode {
  const nixie = useNixieClient();
  const before = props.before;

  const target = {
    prompt: props.prompt,
    ...(props.agentID === undefined ? {} : { agentID: props.agentID }),
  };

  const now = useQuery(
    buildOperationQuery(nixie, 'instructions.read', {
      ...target,
      version: props.version,
    }),
  );

  const earlier = useQuery({
    ...buildOperationQuery(nixie, 'instructions.read', {
      ...target,
      ...(before === null ? {} : { version: before }),
    }),
    enabled: before !== null,
  });

  const error = now.error ?? earlier.error;

  if (error !== null) {
    return (
      <p role="alert">
        The version did not load. {describeRequestError(error)}{' '}
        <Pressable
          kind="plain"
          size="small"
          label="Try again"
          onClick={() => {
            if (now.isError) {
              void now.refetch();
            }

            if (before !== null && earlier.isError) {
              void earlier.refetch();
            }
          }}
        />
      </p>
    );
  }

  if (now.data === undefined || (before !== null && earlier.data === undefined)) {
    return <p className={pageStyles.muted}>Loading the version…</p>;
  }

  const was = before === null || earlier.data === undefined ? [] : listTexts(earlier.data);
  const changes = collectVersionChanges(was, listTexts(now.data));

  return (
    <>
      {changes.length === 0 ? <p className={pageStyles.muted}>The text is unchanged.</p> : null}
      {changes.map((change) => (
        <div className={pageStyles.stack} key={change.part}>
          <strong>{change.label}</strong>
          <TextDifference
            after={change.after}
            before={change.before}
            label={`What version ${String(props.version)} changed in ${change.label}`}
          />
          {match(change.became)
            .with('yours', () =>
              props.isEditing(change.part) ? (
                <p className={pageStyles.muted}>
                  Save or cancel your edit of this text to use these words.
                </p>
              ) : (
                <div className={pageStyles.actions}>
                  <Pressable
                    aria-label={`Use this text of ${change.label}`}
                    label="Use this text"
                    size="small"
                    kind="sky"
                    onClick={() => {
                      props.onUse(change);
                    }}
                    type="button"
                  />
                </div>
              ),
            )
            .with('built-in', () => (
              <p className={pageStyles.muted}>It went back to the built-in text.</p>
            ))
            .with('gone', () => (
              <p className={pageStyles.muted}>This nixie no longer has this part.</p>
            ))
            .exhaustive()}
        </div>
      ))}
    </>
  );
}

function listTexts(read: OutputOf<'instructions.read'>): readonly ShownText[] {
  return 'parts' in read
    ? listShownTexts(read)
    : [
        {
          part: null,
          label: read.prompt === 'persona' ? 'Persona' : 'Agent instructions',
          builtIn: null,
          yours: read.text,
          values: [],
        },
      ];
}
