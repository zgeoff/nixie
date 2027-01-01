import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import type { GoogleAccount } from './types.ts';

export interface PermissionListProps {
  readonly children: ReactNode;
  readonly permissions: GoogleAccount['permissions'];
}

const SHOWN_PERMISSIONS = [
  { key: 'gmail', label: 'Gmail', tools: 'every Gmail tool' },
  {
    key: 'calendar',
    label: 'Calendar events',
    tools: 'every Calendar tool except the list of calendars',
  },
  { key: 'calendar-list', label: 'List of calendars', tools: 'the list of calendars' },
  { key: 'drive', label: 'Drive', tools: 'every Drive tool' },
];

// What the account may be used for, and for each permission it lacks, why and which tools that holds
// back.
export function PermissionList(props: PermissionListProps): ReactNode {
  const granted = SHOWN_PERMISSIONS.filter(
    (shown) => props.permissions[shown.key] === 'granted',
  ).length;

  return (
    <Disclosure
      label="Account details"
      detail={`${granted} of ${SHOWN_PERMISSIONS.length} permissions`}
    >
      <ul
        aria-label="Permissions"
        className={css({
          listStyleType: 'none',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,16rem),1fr))',
          gap: '2',
          paddingBlock: '3',
        })}
      >
        {SHOWN_PERMISSIONS.map((shown) => (
          <li
            className={css({
              textStyle: 'listDetail',
              display: 'flex',
              gap: '2',
              alignItems: 'baseline',
            })}
            key={shown.key}
          >
            <span
              aria-hidden="true"
              className={css({
                flexShrink: '0',
                width: '12px',
                height: '9px',
                borderRadius: 'ground',
                backgroundColor: 'bright.pink',
                '&[data-granted=true]': { backgroundColor: 'bright.sky' },
              })}
              data-granted={props.permissions[shown.key] === 'granted'}
            />
            {shown.label}: {describePermission(props.permissions[shown.key], shown.tools)}
          </li>
        ))}
      </ul>
      {props.children}
    </Disclosure>
  );
}

function describePermission(
  standing: GoogleAccount['permissions'][string] | undefined,
  tools: string,
): string {
  if (standing === 'granted') {
    return 'granted';
  }

  return standing === 'api-off'
    ? `its API is off in your Google project. This holds back ${tools}. Turn the API on, then sign in again.`
    : `you left it out on Google's page. This holds back ${tools}. Sign in again to grant it.`;
}
