import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export interface RuleHistoryProps {
  readonly rule: string;
}

const body = css({
  fontFamily: 'mono',
  fontSize: 'sm',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  padding: '14px',
  backgroundColor: 'bg.slip',
  borderRadius: 'panelField',
});

// Every version of one rule, newest first, with who made it.
export function RuleHistory(props: RuleHistoryProps): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();
  const history = useQuery(buildOperationQuery(nixie, 'rules.history', { rule: props.rule }));

  return (
    <section aria-label="History">
      <h2 className={pageStyles.subheading}>History</h2>
      {history.isPending ? <p role="status">Loading versions…</p> : null}
      {history.isSuccess && history.data.length === 0 ? <p>No versions to show.</p> : null}
      {history.isError ? (
        <div role="alert" className={pageStyles.actions}>
          <p>The history did not load. {describeRequestError(history.error)}</p>
          <button
            className={pageStyles.button}
            type="button"
            onClick={() => {
              void history.refetch();
            }}
          >
            Retry history
          </button>
        </div>
      ) : null}
      <ol className={pageStyles.list}>
        {(history.data ?? []).toReversed().map((version) => (
          <li className={pageStyles.row} key={version.version}>
            <span className={pageStyles.muted}>
              Version {version.version} by{' '}
              {formatActor(version.actorID, actors.youID, actors.labels)} ·{' '}
              <ShownTime atMs={version.atMs} />
            </span>
            {version.body === null ? (
              <span className={pageStyles.muted}>Retired, or would not open.</span>
            ) : (
              <Disclosure label={`${version.body.name} · ${version.body.ruling}`}>
                <pre className={body}>{JSON.stringify(version.body, null, 2)}</pre>
              </Disclosure>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
