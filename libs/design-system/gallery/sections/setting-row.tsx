import type { ReactNode } from 'react';
import { useState } from 'react';
import {
  Icon,
  Pressable,
  SearchField,
  SegmentedControl,
  SettingRow,
  Switch,
} from '../../src/index.ts';

export default function SettingRowSection(): ReactNode {
  const [isOn, setOn] = useState(true);
  const [season, setSeason] = useState('spring');
  const [words, setWords] = useState('');

  return (
    <div>
      <SettingRow
        label="Frost warnings"
        hint="nixie tells you the evening before a cold night."
        icon={<Icon name="call" size="22" />}
        status={isOn ? 'On in this browser' : 'Off'}
        control={(ids) => (
          <Switch
            label="Frost warnings"
            aria-describedby={ids.describedBy ?? ''}
            isOn={isOn}
            onChange={setOn}
          />
        )}
      />
      <SettingRow
        label="Season"
        control={(ids) => (
          <select
            aria-labelledby={ids.labelledBy}
            value={season}
            onChange={(event) => {
              setSeason(event.target.value);
            }}
          >
            <option value="spring">Spring</option>
            <option value="autumn">Autumn, once the leaves are down</option>
          </select>
        )}
      />
      <SettingRow
        label="Sow in"
        hint="Beans wait until the soil is warm."
        isWide
        control={() => (
          <SegmentedControl
            label="Sow in"
            options={[
              { label: 'Spring', value: 'spring' },
              { label: 'Early summer', value: 'summer' },
              { label: 'Autumn', value: 'autumn' },
            ]}
            value={season}
            onChange={setSeason}
          />
        )}
      />
      <SettingRow
        label="Nearest weather station"
        isWide
        control={() => <SearchField label="Find a station" words={words} onSearch={setWords} />}
      />
      <SettingRow
        label="Water now"
        hint="Runs every tap for ten minutes."
        control={() => <Pressable kind="plain" size="small" label="Start" />}
      >
        <p role="alert">The taps did not start.</p>
      </SettingRow>
    </div>
  );
}
