import type { OutputOf } from '@heynixie/contract';
import { CodeBlock, Empty, Loading, Pressable, Stack } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { WordDiff } from '../../system/text/word-diff.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { VersionChange } from './collect-version-changes.ts';
import { collectVersionChanges } from './collect-version-changes.ts';
import { listShownTexts } from './list-shown-texts.ts';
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

  const failed = [now, earlier].filter((read) => read.isError);

  if (failed.length > 0) {
    return (
      <ReadProblem
        read={{
          isError: true,
          isFetching: failed.some((read) => read.isFetching),
          error: failed[0]?.error,
          refetch: () => Promise.all(failed.map((read) => read.refetch())),
        }}
      >
        The version did not load.
      </ReadProblem>
    );
  }

  if (now.data === undefined || (before !== null && earlier.data === undefined)) {
    return <Loading>Loading the version…</Loading>;
  }

  const was = before === null || earlier.data === undefined ? [] : listTexts(earlier.data);
  const changes = collectVersionChanges(was, listTexts(now.data));

  return (
    <Stack>
      {changes.length === 0 ? <Empty>The text is unchanged.</Empty> : null}
      {changes.map((change) => (
        <Stack gap="tight" key={change.part}>
          <strong>{change.label}</strong>
          <CodeBlock label={`What version ${props.version} changed in ${change.label}`}>
            <WordDiff after={change.after} before={change.before} />
          </CodeBlock>
          {match(change.became)
            .with('yours', () =>
              props.isEditing(change.part) ? (
                <p>Save or cancel your edit of this text to use these words.</p>
              ) : (
                <div>
                  <Pressable
                    aria-label={`Use this text of ${change.label}`}
                    kind="plain"
                    label="Use this text"
                    onClick={() => {
                      props.onUse(change);
                    }}
                    size="small"
                  />
                </div>
              ),
            )
            .with('built-in', () => <p>It went back to the built-in text.</p>)
            .with('gone', () => <p>This nixie no longer has this part.</p>)
            .exhaustive()}
        </Stack>
      ))}
    </Stack>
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
