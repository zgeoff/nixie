import { useEffect, useRef } from 'react';

// Answers a signal that aborts once the component leaves the page.
export function useLeaveSignal(): () => AbortSignal {
  const shown = useRef(new AbortController());

  useEffect(() => {
    const controller = new AbortController();

    shown.current = controller;

    return () => {
      controller.abort();
    };
  }, []);

  return () => shown.current.signal;
}
