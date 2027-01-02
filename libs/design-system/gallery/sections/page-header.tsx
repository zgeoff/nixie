import type { ReactNode } from 'react';
import { useRef } from 'react';
import { ActionMenu, Icon, PageHeader, Pressable, Stack } from '../../src/index.ts';
import { css } from '../../src/styled-system/css';

export default function PageHeaderSection(): ReactNode {
  const title = useRef<HTMLHeadingElement>(null);

  return (
    <Stack gap="loose">
      <PageHeader
        title="Garden"
        titleRef={title}
        actions={
          <Pressable
            kind="sky"
            size="medium"
            icon="add"
            label="Add a bed"
            onClick={() => {
              title.current?.focus();
            }}
          />
        }
      />
      <PageHeader
        back={
          <a
            className={css({ alignItems: 'center', display: 'inline-flex', minHeight: '44px' })}
            href="#page-header"
          >
            All beds
          </a>
        }
        title="The herb bed by the back door"
        facts="Planted 4 April · 12 plants"
        actions={
          <>
            <Pressable kind="plain" size="medium" label="Edit" />
            <ActionMenu label="Bed actions" items={[{ label: 'Remove', onSelect: () => {} }]} />
          </>
        }
      />
      <PageHeader
        title="Seed tins"
        actions={
          <ActionMenu label="Tin actions" items={[{ label: 'Remove', onSelect: () => {} }]} />
        }
      />
      <PageHeader icon={<Icon name="mic" size="26" />} title="Rain recordings" />
    </Stack>
  );
}
