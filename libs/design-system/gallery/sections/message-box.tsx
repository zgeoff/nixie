import type { ReactNode } from 'react';
import { useRef } from 'react';
import { MessageBox } from '../../src/index.ts';

export default function MessageBoxSection(): ReactNode {
  const menu = useRef<HTMLDetailsElement>(null);

  return (
    <MessageBox
      aria-label="Message"
      isSendDisabled={false}
      menu={null}
      menuRef={menu}
      placeholder="Write to nixie"
      rows={1}
    />
  );
}
