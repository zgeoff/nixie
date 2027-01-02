import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

const notice = css({
  borderBottomWidth: '1px',
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '3xl',
  overflowWrap: 'anywhere',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
});

const link = css({ color: 'link', textDecoration: 'underline' });

// Says on every page what nixie can't do until it is fixed, each with a link to where to fix it.
export function PlatformIssuesNotice(): ReactNode {
  const nixie = useNixieClient();
  const report = useQuery(buildOperationQuery(nixie, 'health.read', {}));
  const issues = report.data?.issues ?? [];

  if (issues.length === 0) {
    return null;
  }

  return (
    <div className={notice} role="status">
      <ul aria-label="Platform issues">
        {issues.map((issue) => (
          <li key={issue.issueID}>
            <Link className={link} to={issue.page}>
              {formatOutsideText(issue.text)}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
