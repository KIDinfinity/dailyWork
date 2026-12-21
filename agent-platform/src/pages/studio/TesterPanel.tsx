import { useEffect, useState } from 'react';
import { Tabs } from 'antd';
import ToolTester from './testers/ToolTester';
import SkillTester from './testers/SkillTester';
import WorkflowTester from './testers/WorkflowTester';
import AgentTester from './testers/AgentTester';
import type { ResourceType } from '../../types';

export interface TesterPreselect {
  type: ResourceType;
  resourceId: string;
}

interface Props {
  /** Set when the user jumped here from Assets' "Test" action on a specific row. */
  preselect: TesterPreselect | null;
}

const tabKeys: ResourceType[] = ['tool', 'skill', 'workflow', 'agent'];

/**
 * Tester module — one page, tabbed by asset type, so Tool/Skill/Workflow/Agent
 * testing share a single navigable surface instead of four separate pages.
 */
export default function TesterPanel({ preselect }: Props) {
  const [activeTab, setActiveTab] = useState<ResourceType>(preselect?.type || 'tool');

  useEffect(() => {
    if (preselect) setActiveTab(preselect.type);
  }, [preselect]);

  const preselectFor = (type: ResourceType) => (preselect?.type === type ? preselect.resourceId : undefined);

  return (
    <div style={{ padding: '0 24px' }}>
      <Tabs
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key as ResourceType)}
        items={tabKeys.map((key) => ({
          key,
          label: key.charAt(0).toUpperCase() + key.slice(1),
          children: {
            tool: <ToolTester preselectId={preselectFor('tool')} />,
            skill: <SkillTester preselectId={preselectFor('skill')} />,
            workflow: <WorkflowTester preselectId={preselectFor('workflow')} />,
            agent: <AgentTester preselectId={preselectFor('agent')} />,
          }[key],
        }))}
      />
    </div>
  );
}
