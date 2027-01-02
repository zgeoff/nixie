import type { ReactNode } from 'react';
import { useId } from 'react';
import type { ListHeadingProps } from '../list-heading/list-heading.tsx';
import { ListHeading } from '../list-heading/list-heading.tsx';
import { css } from '../styled-system/css';

const sectionStyles = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  minWidth: '0',
  '* + &': { marginTop: '4' },
  '&[hidden]': { display: 'none' },
});

interface SectionProps extends ListHeadingProps {
  // hides the whole part, and keeps what you typed in it
  readonly hidden?: boolean | undefined;
  readonly children: ReactNode;
}

// A part of a page that a screen reader lists by the name of its heading.
export function Section(props: SectionProps): ReactNode {
  const { children, hidden, id, ...headingProps } = props;
  const ownID = useId();
  const headingID = id ?? ownID;

  return (
    <section aria-labelledby={headingID} className={sectionStyles} hidden={hidden}>
      <ListHeading {...headingProps} id={headingID} />
      {children}
    </section>
  );
}
