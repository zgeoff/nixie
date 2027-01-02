import type { ReactNode } from 'react';
import { useState } from 'react';
import { List, LoadMore, Row, Stack } from '../../src/index.ts';

export default function LoadMoreSection(): ReactNode {
  const [count, setCount] = useState(2);

  return (
    <Stack gap="loose">
      <Stack>
        <List>
          {Array.from({ length: count }, (_, index) => (
            <Row key={index} title={`Harvest ${String(index + 1)}`} />
          ))}
        </List>
        {count < 6 ? (
          <LoadMore
            label="Older harvests"
            isLoading={false}
            loadsOnScroll={count < 4}
            onLoad={() => {
              setCount(count + 1);
            }}
          />
        ) : null}
      </Stack>
      <LoadMore label="Older harvests" isLoading onLoad={() => {}} />
      <LoadMore
        label="Older harvests"
        failure="The older harvests did not load."
        isLoading={false}
        onLoad={() => {}}
      />
    </Stack>
  );
}
