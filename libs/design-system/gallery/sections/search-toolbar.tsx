import type { ReactNode } from 'react';
import { useState } from 'react';
import {
  List,
  Row,
  SearchField,
  SearchForm,
  SearchToolbar,
  SegmentedControl,
  Stack,
} from '../../src/index.ts';

export default function SearchToolbarSection(): ReactNode {
  const [words, setWords] = useState('');
  const [bed, setBed] = useState('herbs');

  const filter = (
    <SegmentedControl
      label="Bed"
      options={[
        { label: 'All', value: 'all' },
        { label: 'Herbs', value: 'herbs' },
        { label: 'Roots', value: 'roots' },
      ]}
      value={bed}
      onChange={setBed}
    />
  );

  return (
    <Stack gap="loose">
      <SearchToolbar
        isSticky
        search={
          <SearchForm label="Find a plant" words={words} onSearch={setWords} onSubmit={() => {}} />
        }
        onClear={
          bed === 'all'
            ? undefined
            : () => {
                setBed('all');
              }
        }
      >
        {filter}
      </SearchToolbar>
      <List>
        <Row title="Thyme" />
        <Row title="Carrot" />
      </List>
      <SearchToolbar search={<SearchField label="Find a tool" words="" onSearch={() => {}} />} />
      <SearchToolbar
        search={<SearchField label="Find a seed" words="bean" onSearch={() => {}} />}
        status="Searching every bed"
      >
        {filter}
      </SearchToolbar>
    </Stack>
  );
}
