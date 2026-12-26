import type { ReactNode } from 'react';
import { useState } from 'react';
import { usePopupThread } from '../questions/use-popup-thread.ts';

interface StubThreadPageProps {
  readonly threadID: string;
}

// Shows a thread until you press "Change pages", and again after the next press.
export function StubThreadPage(props: StubThreadPageProps): ReactNode {
  const [isOpen, setOpen] = useState(true);

  return (
    <>
      {isOpen ? <ShownThread threadID={props.threadID} /> : <p>another page</p>}
      <button
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        Change pages
      </button>
    </>
  );
}

function ShownThread(props: StubThreadPageProps): ReactNode {
  usePopupThread(props.threadID);

  return <p>the thread</p>;
}
