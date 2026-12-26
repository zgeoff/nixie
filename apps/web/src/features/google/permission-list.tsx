import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { GoogleAccount } from './types.ts';

export interface PermissionListProps {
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
  return (
    <ul aria-label="Permissions" className={pageStyles.list}>
      {SHOWN_PERMISSIONS.map((shown) => (
        <li className={pageStyles.muted} key={shown.key}>
          {shown.label}: {describePermission(props.permissions[shown.key], shown.tools)}
        </li>
      ))}
    </ul>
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
