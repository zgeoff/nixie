import type { ReactNode } from 'react';
import { VersionLabel, VersionLayout, VersionList, VersionRow } from '../../src/index.ts';

export default function VersionLayoutSection(): ReactNode {
  return (
    <VersionLayout
      version={2}
      latest={2}
      older={
        <button type="button" aria-label="Older">
          <VersionLabel label="Older" />
        </button>
      }
      history={
        <VersionList>
          <VersionRow title={<a href="#version-layout">Moved the beans</a>} when="Today" selected />
          <VersionRow title={<a href="#version-layout">First plan</a>} when="2 April" />
        </VersionList>
      }
    >
      <p>Beans by the fence, peas under the net.</p>
    </VersionLayout>
  );
}
