import { useEffect, useState } from 'react';

// A URL for the blob, which the browser frees when the blob changes or the component leaves.
export function useBlobURL(blob: Blob | undefined): string | null {
  const [held, setHeld] = useState<{ blob: Blob; url: string } | null>(null);

  useEffect(() => {
    if (blob === undefined) {
      setHeld(null);

      return;
    }

    const url = URL.createObjectURL(blob);

    setHeld({ blob, url });

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  return held !== null && held.blob === blob ? held.url : null;
}
