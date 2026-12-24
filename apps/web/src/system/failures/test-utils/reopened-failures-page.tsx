import type { ReactNode } from 'react';
import { useState } from 'react';
import { FailuresPage } from '../failures-page.tsx';

// The page, with a button that opens it anew on what the browser already holds, as a link from another
// page does.
export function ReopenedFailuresPage(): ReactNode {
  const [visit, setVisit] = useState(1);

  return (
    <>
      <button
        onClick={() => {
          setVisit(visit + 1);
        }}
        type="button"
      >
        Open it again
      </button>
      <FailuresPage key={visit} />
    </>
  );
}
