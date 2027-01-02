import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { InlineLink } from '../../system/links/inline-link.ts';
import { PageNotice } from '../../system/shell/page-notice.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

// Says on every page what nixie can't do until it is fixed, each with a link to where to fix it.
export function PlatformIssuesNotice(): ReactNode {
  const nixie = useNixieClient();
  const report = useQuery(buildOperationQuery(nixie, 'health.read', {}));
  const issues = report.data?.issues ?? [];

  if (issues.length === 0) {
    return null;
  }

  return (
    <div role="status">
      <PageNotice tone="yellow">
        <ul aria-label="Platform issues">
          {issues.map((issue) => (
            <li key={issue.issueID}>
              <InlineLink to={issue.page}>{formatOutsideText(issue.text)}</InlineLink>
            </li>
          ))}
        </ul>
      </PageNotice>
    </div>
  );
}
