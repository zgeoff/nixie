import { Badge, Disclosure, List, Row, Stack } from '@heynixie/design-system';
import type { ReactNode } from 'react';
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
      <Stack>
        <List aria-label="Permissions" density="compact">
          {SHOWN_PERMISSIONS.map((shown) => {
            const standing = props.permissions[shown.key];

            return (
              <Row
                facts={describePermission(standing, shown.tools)}
                key={shown.key}
                mark={standing === 'granted' ? null : <Badge tone="pink">Missing</Badge>}
                title={shown.label}
              />
            );
          })}
        </List>
        {props.children}
      </Stack>
    </Disclosure>
  );
}

function describePermission(
  standing: GoogleAccount['permissions'][string] | undefined,
  tools: string,
): string {
  if (standing === 'granted') {
    return 'Granted';
  }

  return standing === 'api-off'
    ? `Its API is off in your Google project. This holds back ${tools}. Turn the API on, then sign in again.`
    : `You left it out on Google's page. This holds back ${tools}. Sign in again to grant it.`;
}
