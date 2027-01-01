import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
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

const summary = css({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '16px',
  justifyContent: 'space-between',
  paddingBlock: '12px',
  '& > div': { flex: '1 1 12rem', minWidth: '0' },
});

const blocks = css({
  display: 'flex',
  gap: '3px',
  flexWrap: 'wrap',
  width: 'fit-content',
  marginTop: '8px',
  borderBottomWidth: '1px',
  borderColor: 'border.ground',
  paddingBottom: '2px',
  '& span': {
    display: 'block',
    width: '19px',
    height: '12px',
    borderRadius: '5px',
    backgroundColor: 'bright.pink',
    borderWidth: 'picture',
    borderColor: 'border.block',
  },
  '& [data-ready=true]': { backgroundColor: 'bright.sky' },
});

function HealthReport(): ReactNode {
  const nixie = useNixieClient();
  const health = useQuery(buildOperationQuery(nixie, 'health.read', {}));

  if (health.isError) {
    return (
      <div className={pageStyles.stack}>
        <p role="alert">The health did not load. Reload to try again.</p>
        <div>
          <Pressable
            size="medium"
            kind="plain"
            label="Reload"
            disabled={health.isFetching}
            onClick={() => void health.refetch()}
          />
        </div>
      </div>
    );
  }

  if (!health.isSuccess) {
    return <p className={pageStyles.muted}>Reading the health…</p>;
  }

  const parts = health.data.parts;
  const ready = parts.filter((part) => part.isReady);

  const noted = parts.flatMap((part) =>
    part.isReady && part.note !== undefined ? [{ part: part.part, text: part.note }] : [],
  );

  const failing = parts.flatMap((part) =>
    part.isReady ? [] : [{ part: part.part, text: formatSentenceStart(part.reason) }],
  );

  return (
    <>
      <div className={summary}>
        <div role="status">
          <p className={css({ textStyle: 'panelTitle' })}>
            {parts.length === 0
              ? 'No checks reported.'
              : `${String(ready.length)} of ${String(parts.length)} ready`}
          </p>
          <div aria-hidden="true" className={blocks}>
            {parts.map((part) => (
              <span
                key={part.part}
                data-ready={part.isReady}
                title={formatSentenceStart(part.part)}
              />
            ))}
          </div>
        </div>
        <Pressable
          label="Check again"
          size="medium"
          kind="plain"
          disabled={health.isFetching}
          onClick={() => void health.refetch()}
        />
      </div>
      {failing.length === 0 ? null : (
        <section className={pageStyles.stack}>
          <h2 className={pageStyles.subheading}>Not ready</h2>
          <PartLines label="Not ready" lines={failing} />
        </section>
      )}
      {noted.length === 0 ? null : <PartLines label="Health" lines={noted} />}
      {ready.length === 0 ? null : (
        <Disclosure label="Ready checks">
          <ul
            aria-label="Ready checks"
            className={css({ display: 'flex', flexWrap: 'wrap', gap: '2', marginTop: '3' })}
          >
            {ready.map((part) => (
              <li
                key={part.part}
                className={css({
                  backgroundColor: 'bg.slip',
                  borderRadius: 'chip',
                  textStyle: 'noteStrong',
                  paddingBlock: '2',
                  paddingInline: '3',
                })}
              >
                {formatSentenceStart(part.part)}
              </li>
            ))}
          </ul>
        </Disclosure>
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

const list = css({
  display: 'grid',
  '& > div': {
    display: 'grid',
    gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'minmax(8rem,1fr) minmax(0,3fr)' },
    gap: { base: '4px', md: '18px' },
    paddingBlock: '14px',
    borderBottomWidth: '1px',
    borderColor: 'border.hairline',
  },
  '& dd': { textStyle: 'listWords' },
  '&[aria-label="Not ready"] dt::before': {
    content: '""',
    display: 'inline-block',
    height: '10px',
    width: '14px',
    marginRight: '8px',
    borderRadius: '4px',
    backgroundColor: 'bright.pink',
  },
});

const term = css({ textStyle: 'panelTitle' });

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
