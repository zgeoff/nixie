import {
  CodeBlock,
  Disclosure,
  Empty,
  Loading,
  Section,
  VersionList,
  VersionRow,
} from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export interface RuleHistoryProps {
  readonly rule: string;
}

// Every version of one rule, newest first, with who made it.
export function RuleHistory(props: RuleHistoryProps): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();
  const history = useQuery(buildOperationQuery(nixie, 'rules.history', { rule: props.rule }));
  const versions = history.data ?? [];

  return (
    <Section title="History">
      {history.isPending ? <Loading>Loading versions…</Loading> : null}
      {history.data?.length === 0 ? <Empty>No versions to show.</Empty> : null}
      <ReadProblem read={history}>The history did not load.</ReadProblem>
      {versions.length === 0 ? null : (
        <VersionList>
          {versions.toReversed().map((version) => (
            <VersionRow
              key={version.version}
              title={`Version ${String(version.version)} by ${formatActor(version.actorID, actors.youID, actors.labels)}`}
              when={<ShownTime atMs={version.atMs} />}
            >
              {version.body === null ? (
                <p>Retired, or would not open.</p>
              ) : (
                <Disclosure label={`${version.body.name} · ${version.body.ruling}`}>
                  <CodeBlock label={`Version ${String(version.version)} as JSON`}>
                    {JSON.stringify(version.body, null, 2)}
                  </CodeBlock>
                </Disclosure>
              )}
            </VersionRow>
          ))}
        </VersionList>
      )}
    </Section>
  );
}
