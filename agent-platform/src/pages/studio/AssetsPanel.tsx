import { useState } from 'react';
import { Tabs } from 'antd';
import AssetTable from '../../components/studio/AssetTable';
import type { Resource, ResourceType } from '../../types';

interface Props {
  /** Called when the user clicks "Test" on an asset row — jumps to the Tester module. */
  onTest: (resource: Resource) => void;
}

const tabItems: { key: ResourceType; label: string }[] = [
  { key: 'tool', label: 'Tools' },
  { key: 'skill', label: 'Skills' },
  { key: 'workflow', label: 'Workflows' },
  { key: 'agent', label: 'Agents' },
];

/**
 * Assets module — browse and manage existing Tool / Skill / Workflow / Agent
 * definitions. Creation happens in the Designer module; this is list +
 * view/edit/delete/duplicate/export/test only.
 */
export default function AssetsPanel({ onTest }: Props) {
  const [activeType, setActiveType] = useState<ResourceType>('tool');

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto', padding: '0 24px' }}>
      <Tabs
        activeKey={activeType}
        onChange={(key) => setActiveType(key as ResourceType)}
        items={tabItems.map((item) => ({
          key: item.key,
          label: item.label,
          children: <AssetTable resourceType={item.key} onTest={onTest} />,
        }))}
      />
    </div>
  );
}
