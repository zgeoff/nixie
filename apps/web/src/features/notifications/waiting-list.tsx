import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { NotificationsRead } from './types.ts';

export interface WaitingListProps {
  readonly waiting: NotificationsRead['waiting'];
}

// How many things wait on each page, the numbers that a notification adds up.
export function WaitingList(props: WaitingListProps): ReactNode {
  return (
    <section aria-labelledby="notifications-waiting" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id="notifications-waiting">
        What waits for you
      </h2>
      {props.waiting.length === 0 ? (
        <p>Nothing waits for you now.</p>
      ) : (
        <ul className={pageStyles.list}>
          {props.waiting.map((source) => (
            <li className={pageStyles.row} key={source.page}>
              <Link className={pageStyles.link} to={source.page}>
                {source.label}: {source.count}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
