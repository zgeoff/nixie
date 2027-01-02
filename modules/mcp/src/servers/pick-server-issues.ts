import type { PartIssue, PartReport } from '@heynixie/kernel';
import type { ConnectedServer } from '../types.ts';
import { isSignInNeeded } from './is-sign-in-needed.ts';

type CheckedServer = Pick<ConnectedServer, 'access' | 'id' | 'isUnhealthy' | 'name'>;

// One issue for each server whose sign-in ended or that can't be reached. One that the user never
// signed in to waits for them on its own page, so it is no issue.
export function pickServerIssues(servers: readonly CheckedServer[]): PartReport {
  const [first, ...rest] = servers.flatMap((server) => {
    const issue = buildIssue(server);

    return issue === null ? [] : [issue];
  });

  return first === undefined ? { isReady: true } : { isReady: false, issues: [first, ...rest] };
}

function buildIssue(server: CheckedServer): PartIssue | null {
  const name = `The tool server ${server.name}`;

  if (isSignInNeeded(server)) {
    return server.access.isEnded
      ? { key: server.id, text: `${name} needs a new sign-in.`, needsUser: true }
      : null;
  }

  return server.isUnhealthy
    ? { key: server.id, text: `${name} can't be reached.`, needsUser: false }
    : null;
}
