import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import type { OtherWork } from './types.ts';

export interface OtherWorkSectionProps {
  readonly work: OtherWork;
}

// Work beside the tasks that another feature gives, such as coding sessions, with what waits for you
// first.
export function OtherWorkSection(props: OtherWorkSectionProps): ReactNode {
  const work = props.work;

  if (work.rows.length === 0) {
    return null;
  }

  const rows = work.rows.toSorted(
    (left, right) => Number(right.waitsForYou) - Number(left.waitsForYou),
  );

  return (
    <section aria-label={work.label}>
      <h2 className={pageStyles.subheading}>{work.label}</h2>
      <ul className={pageStyles.list}>
        {rows.map((row) => (
          <OtherWorkRow key={`${row.subject.type}/${row.subject.id}`} row={row} />
        ))}
      </ul>
    </section>
  );
}

interface OtherWorkRowProps {
  readonly row: OtherWork['rows'][number];
}

function OtherWorkRow(props: OtherWorkRowProps): ReactNode {
  const row = props.row;
  const name = formatOutsideText(row.name);
  const state = row.state ?? (row.waitsForYou ? 'waits for you' : null);

  return (
    <li aria-label={name} className={pageStyles.row}>
      <Link className={pageStyles.link} to={row.href}>
        {name}
      </Link>
      <span className={pageStyles.muted}>
        {state === null ? null : `${state} · `}
        {row.how === 'started'
          ? 'runs outside nixie, which started it'
          : 'runs outside nixie, which follows it and did not start it'}
        {row.lastEventAtMs === null ? (
          ' · no event yet'
        ) : (
          <>
            {' '}
            · last event <ShownTime atMs={row.lastEventAtMs} />
          </>
        )}
      </span>
    </li>
  );
}
