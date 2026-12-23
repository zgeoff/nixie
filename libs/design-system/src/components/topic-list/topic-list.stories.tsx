import { useState } from 'react';
import { TopicList } from './topic-list.tsx';

const meta = { title: 'Parts / Topic list' };

export default meta;

const topics = [
  { count: 31, id: 'garden', name: 'Garden' },
  { count: 12, id: 'garden/beds', isInside: true, name: 'Beds' },
  { count: 4, id: 'garden/tools', isInside: true, name: 'Tools' },
];

export function OneLevelIn() {
  const [selectedID, setSelectedID] = useState('garden/beds');

  return (
    <TopicList onBack={() => {}} onSelect={setSelectedID} selectedID={selectedID} topics={topics} />
  );
}
