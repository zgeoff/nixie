import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatSentenceStart } from '../../system/utils/format-sentence-start.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

// The line that each part of nixie writes about itself, then each part that isn't ready, with its
// reason.
export function HealthPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Health</h1>
      <HealthReport />
    </main>
  );
}

function HealthReport(): ReactNode {
  const nixie = useNixieClient();
  const health = useQuery(buildOperationQuery(nixie, 'health.read', {}));

  if (health.isError) {
    return <p role="alert">The health did not load. Reload to try again.</p>;
  }

  if (!health.isSuccess) {
    return <p className={pageStyles.muted}>Reading the health…</p>;
  }

  const parts = health.data.parts;

  const noted = parts.flatMap((part) =>
    part.isReady && part.note !== undefined ? [{ part: part.part, text: part.note }] : [],
  );

  const failing = parts.flatMap((part) =>
    part.isReady ? [] : [{ part: part.part, text: formatSentenceStart(part.reason) }],
  );

  return (
    <>
      {noted.length === 0 ? null : <PartLines label="Health" lines={noted} />}
      {failing.length === 0 ? null : (
        <section className={pageStyles.stack}>
          <h2 className={pageStyles.subheading}>Not ready</h2>
          <PartLines label="Not ready" lines={failing} />
        </section>
      )}
    </>
  );
}

interface PartLine {
  readonly part: string;
  readonly text: string;
}

interface PartLinesProps {
  readonly label: string;
  readonly lines: readonly PartLine[];
}

const list = css({ display: 'grid', gap: '3' });
const term = css({ color: 'textMuted' });

function PartLines(props: PartLinesProps): ReactNode {
  return (
    <dl aria-label={props.label} className={list}>
      {props.lines.map((line) => (
        <div key={line.part}>
          <dt className={term}>{formatSentenceStart(line.part)}</dt>
          <dd>{line.text}</dd>
        </div>
      ))}
    </dl>
  );
}
