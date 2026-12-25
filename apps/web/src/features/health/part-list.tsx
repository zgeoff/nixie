import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatPartName } from './format-part-name.ts';
import { formatPartText } from './format-part-text.ts';
import type { ShownPart } from './types.ts';

export interface PartListProps {
  readonly heading: string;
  readonly parts: readonly ShownPart[];
}

export function PartList(props: PartListProps): ReactNode {
  if (props.parts.length === 0) {
    return null;
  }

  return (
    <section>
      <h2 className={pageStyles.subheading}>{props.heading}</h2>
      <ul aria-label={props.heading} className={pageStyles.list}>
        {props.parts.map((part) => (
          <PartRow key={part.part} part={part} />
        ))}
      </ul>
    </section>
  );
}

interface PartRowProps {
  readonly part: ShownPart;
}

// The part whose reasons another page of the web client gives in full.
const WORK_PART = 'work';
const name = css({ fontWeight: 'semibold' });

function PartRow(props: PartRowProps): ReactNode {
  const text = formatPartText(props.part);

  return (
    <li className={pageStyles.row}>
      <span className={name}>{formatPartName(props.part.part)}</span>
      {text === null ? null : <p>{text}</p>}
      {props.part.part === WORK_PART ? (
        <Link className={pageStyles.link} to="/failures">
          What keeps failing
        </Link>
      ) : null}
    </li>
  );
}
