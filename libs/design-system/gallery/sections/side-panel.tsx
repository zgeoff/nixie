import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { Inline, MoreButton, Pressable, SidePanel, Stack } from '../../src/index.ts';

export default function SidePanelSection(): ReactNode {
  const anchor = `--panel-${useId().replaceAll(/[^\w-]/gu, '')}` as const;
  const [open, setOpen] = useState<'anchor' | 'beside' | 'start' | null>(null);

  const close = (): void => {
    setOpen(null);
  };

  return (
    <Inline>
      <Pressable
        aria-label="Browse beds"
        icon="menu"
        kind="quiet"
        onClick={() => {
          setOpen('start');
        }}
        shape="round"
        size="small"
      />
      <span style={{ anchorName: anchor }}>
        <MoreButton
          aria-label="Garden controls"
          onClick={() => {
            setOpen('anchor');
          }}
        />
      </span>
      <Pressable
        kind="plain"
        label="Bed details"
        onClick={() => {
          setOpen('beside');
        }}
        size="small"
      />
      {open === 'beside' ? (
        <SidePanel
          actions={
            <Pressable aria-label="Copy" icon="copy" kind="plain" shape="round" size="small" />
          }
          facts="Planted in spring"
          footer="1 of 4"
          heading="Herb spiral"
          onClose={close}
          placement={{ kind: 'beside', side: 'right' }}
        >
          Thyme grows at the top, where it stays dry.
        </SidePanel>
      ) : null}
      {open === null || open === 'beside' ? null : (
        <SidePanel
          heading={open === 'start' ? 'Browse beds' : 'Garden controls'}
          onClose={close}
          placement={open === 'start' ? { kind: 'start' } : { kind: 'anchor', name: anchor }}
        >
          <Stack gap="tight">
            <Pressable kind="plain" label="Herb spiral" onClick={close} size="small" />
            <Pressable kind="plain" label="Root bed" onClick={close} size="small" />
          </Stack>
        </SidePanel>
      )}
    </Inline>
  );
}
