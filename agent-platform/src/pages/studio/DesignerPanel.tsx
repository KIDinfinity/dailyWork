import { useState } from 'react';
import { Card, Radio, Input, Button, Typography, Tabs, Tag, Space, Empty, message, Spin, Descriptions } from 'antd';
import { SendOutlined, SaveOutlined, BulbOutlined } from '@ant-design/icons';
import { useResourceStore } from '../../store/resourceStore';
import { generateAsset } from '../../services/designerService';
import ChainFlow from '../../components/studio/ChainFlow';
import type { Resource, ResourceType, Tool, Skill, Workflow, AgentResource } from '../../types';
import { theme } from '../../theme';
import './DesignerPanel.css';

const { TextArea } = Input;
const { Title, Text, Paragraph } = Typography;

const typeOptions: { label: string; value: ResourceType }[] = [
  { label: 'Tool', value: 'tool' },
  { label: 'Skill', value: 'skill' },
  { label: 'Workflow', value: 'workflow' },
  { label: 'Agent', value: 'agent' },
];

const examplePlaceholders: Record<ResourceType, string> = {
  tool: 'e.g. Create a tool that queries customer profile information.',
  skill: 'e.g. Create a skill that finds the owner of an order.',
  workflow: 'e.g. Create a workflow that finds an order owner and sends a notification email.',
  agent: 'e.g. Create an agent that handles claim processing.',
};

export default function DesignerPanel() {
  const { resources, addResource } = useResourceStore();
  const [assetType, setAssetType] = useState<ResourceType>('workflow');
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [draft, setDraft] = useState<Resource | null>(null);
  const [saving, setSaving] = useState(false);

  const handleGenerate = async () => {
    const trimmed = prompt.trim();
    if (!trimmed) return;

    setGenerating(true);
    setDraft(null);
    try {
      const asset = await generateAsset(assetType, trimmed, resources);
      setDraft(asset);
    } catch (e) {
      message.error(`Failed to generate ${assetType}: ${(e as Error).message}`);
    } finally {
      setGenerating(false);
    }
  };

  const handleSave = () => {
    if (!draft) return;
    setSaving(true);
    try {
      addResource(draft);
      message.success(`${draft.name} saved to packages/${assetType}s/${draft.id}.json`);
      setDraft(null);
      setPrompt('');
    } finally {
      setSaving(false);
    }
  };

  const nameLookup = (type: ResourceType, id: string) => {
    const found = resources.find((r) => r.type === type && r.id === id);
    return found?.name || id;
  };

  const renderVisual = () => {
    if (!draft) return null;

    if (draft.type === 'tool') {
      const t = draft as Tool;
      return (
        <Descriptions column={1} size="small" bordered>
          <Descriptions.Item label="Tool Name">{t.name}</Descriptions.Item>
          <Descriptions.Item label="Input Schema">
            <pre className="designer-schema">{JSON.stringify(t.inputSchema, null, 2)}</pre>
          </Descriptions.Item>
          <Descriptions.Item label="Output Schema">
            <pre className="designer-schema">{JSON.stringify(t.outputSchema, null, 2)}</pre>
          </Descriptions.Item>
        </Descriptions>
      );
    }

    if (draft.type === 'skill') {
      const s = draft as Skill;
      return (
        <ChainFlow
          emptyText="No tools in this skill"
          nodes={s.tools.map((toolId) => ({
            key: toolId,
            label: nameLookup('tool', toolId),
            sublabel: toolId,
            color: theme.traceTool,
          }))}
        />
      );
    }

    if (draft.type === 'workflow') {
      const w = draft as Workflow;
      return (
        <ChainFlow
          emptyText="No steps in this workflow"
          nodes={w.steps.map((step) => ({
            key: step.id,
            label: nameLookup('skill', step.skillId),
            sublabel: step.description,
            color: theme.traceSkill,
          }))}
        />
      );
    }

    if (draft.type === 'agent') {
      const a = draft as AgentResource;
      return (
        <Descriptions column={1} size="small" bordered>
          <Descriptions.Item label="Available Skills">
            {a.availableSkills.length
              ? a.availableSkills.map((id) => <Tag key={id}>{nameLookup('skill', id)}</Tag>)
              : <Text type="secondary">none</Text>}
          </Descriptions.Item>
          <Descriptions.Item label="Available Workflows">
            {a.availableWorkflows.length
              ? a.availableWorkflows.map((id) => <Tag key={id}>{nameLookup('workflow', id)}</Tag>)
              : <Text type="secondary">none</Text>}
          </Descriptions.Item>
          <Descriptions.Item label="Available Tools">
            {a.availableTools.length
              ? a.availableTools.map((id) => <Tag key={id}>{nameLookup('tool', id)}</Tag>)
              : <Text type="secondary">none</Text>}
          </Descriptions.Item>
        </Descriptions>
      );
    }

    return null;
  };

  return (
    <div className="designer-panel">
      <div className="designer-header">
        <Title level={3}>
          <BulbOutlined style={{ color: theme.primary, marginRight: 8 }} />
          Designer
        </Title>
        <Text type="secondary">
          Describe the asset you want, and AI will generate a structured definition for review before saving.
        </Text>
      </div>

      <Card title="Asset Type" className="designer-type-card">
        <Radio.Group
          options={typeOptions}
          optionType="button"
          value={assetType}
          onChange={(e) => {
            setAssetType(e.target.value);
            setDraft(null);
          }}
          disabled={generating}
        />
      </Card>

      <Card title="Describe What You Need" className="designer-input-card">
        <TextArea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={examplePlaceholders[assetType]}
          autoSize={{ minRows: 3, maxRows: 8 }}
          disabled={generating}
        />
        <div className="designer-input-actions">
          <Button
            type="primary"
            icon={<SendOutlined />}
            onClick={handleGenerate}
            loading={generating}
            disabled={!prompt.trim()}
          >
            Generate
          </Button>
        </div>
      </Card>

      {generating && (
        <Card className="designer-review-card">
          <div className="designer-generating">
            <Spin size="large" />
            <Text type="secondary" style={{ marginTop: 16, display: 'block' }}>
              Generating {assetType}...
            </Text>
          </div>
        </Card>
      )}

      {draft && !generating && (
        <Card
          title={
            <Space>
              <Tag color={theme.primary}>{assetType.toUpperCase()}</Tag>
              <span>{draft.name}</span>
            </Space>
          }
          extra={
            <Button type="primary" icon={<SaveOutlined />} onClick={handleSave} loading={saving}>
              Save
            </Button>
          }
          className="designer-review-card"
        >
          <Paragraph type="secondary">{draft.description}</Paragraph>
          <Tabs
            items={[
              {
                key: 'visual',
                label: 'Visual View',
                children: renderVisual() || <Empty description="Nothing to visualize" />,
              },
              {
                key: 'json',
                label: 'JSON View',
                children: <pre className="designer-json">{JSON.stringify(draft, null, 2)}</pre>,
              },
            ]}
          />
        </Card>
      )}
    </div>
  );
}
