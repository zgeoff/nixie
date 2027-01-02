import type { ReactNode } from 'react';
import { ConfirmButtons } from '../../src/index.ts';

export default function ConfirmButtonsSection(): ReactNode {
  return (
    <ConfirmButtons
      cancelLabel="Keep it"
      confirmLabel="Dig it up"
      disabled={false}
      onCancel={() => {}}
      onConfirm={() => {}}
      pending={false}
    />
  );
}
