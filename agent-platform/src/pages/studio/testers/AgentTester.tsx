import { useEffect, useState } from 'react';
import { Input, Button, Card, Space, Typography, Tag, Empty, message, Spin, Checkbox } from 'antd';
import {
  ExperimentOutlined,
  SendOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  RobotOutlined,
  ApartmentOutlined,
} from '@ant-design/icons';
import { useResourceStore } from '../../../store/resourceStore';
import { callLLM } from '../../../services/llmService';
import type { Plan } from '../../../types';
import { theme } from '../../../theme';
import '../TesterShared.css';

const { TextArea } = Input;
const { Title, Text } = Typography;

const REVIEW_CHECKLIST = [
  'Correct Agent Selected',
  'Correct Workflow Selected',
  'Correct Skill Selected',
  'Correct Tool Chain',
  'Plan Matches Expectation',
];

interface Props {
  preselectId?: string;
}

/**
 * Agent Test = planning validation only. Never executes anything — the
 * agent selects a workflow/skills/tools and produces a plan for a human to
 * review against the checklist below.
 */
export default function AgentTester({ preselectId }: Props) {
  const { getAgents, getSkills, getTools, getWorkflows } = useResourceStore();
  const agents = getAgents();
  const skills = getSkills();
  const tools = getTools();
  const workflows = getWorkflows();

  const [selectedAgentId, setSelectedAgentId] = useState<string>(preselectId || '');
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  const selectedAgent = agents.find((a) => a.id === selectedAgentId) || null;

  useEffect(() => {
    if (preselectId) setSelectedAgentId(preselectId);
  }, [preselectId]);

  const handleGenerate = async () => {
    const trimmed = prompt.trim();
    if (!trimmed || !selectedAgent) return;

    setGenerating(true);
    setChecked({});
    try {
      const agentTools = tools.filter((t) => selectedAgent.availableTools.includes(t.id));
      const agentSkills = skills.filter((s) => selectedAgent.availableSkills.includes(s.id));
      const agentWorkflows = workflows.filter((w) => selectedAgent.availableWorkflows.includes(w.id));

      const toolList = agentTools.map((t) => `- ${t.id}: ${t.name} — ${t.description}`).join('\n');
      const skillList = agentSkills.map((s) => `- ${s.id}: ${s.name} — ${s.description} (tools: ${s.tools.join(', ')})`).join('\n');
      const workflowList = agentWorkflows.map((w) => `- ${w.id}: ${w.name} — ${w.description}`).join('\n');

      const systemPrompt = [
        `You are ${selectedAgent.name}. ${selectedAgent.description}`,
        '',
        'You are a PLANNING-ONLY agent. You must NOT execute anything.',
        'Generate a structured execution plan in JSON format.',
        '',
        '## Available Workflows',
        workflowList || '(none)',
        '',
        '## Available Skills',
        skillList || '(none)',
        '',
        '## Available Tools',
        toolList || '(none)',
        '',
        '## Response Format',
        'Respond with ONLY a JSON object:',
        '{',
        '  "workflowId": "<workflow id or empty string>",',
        '  "plan": [',
        '    { "stepId": "step-1", "skillId": "<skill id>", "toolIds": ["<tool id>"], "description": "<what this step does>" }',
        '  ],',
        '  "summary": "<brief explanation of the plan>"',
        '}',
        '',
        'Rules:',
        '- Prefer selecting an existing workflow when one fits the request',
        '- Each step must reference a valid skillId from the available skills',
        '- Each step must list at least one toolId from the available tools',
        '- Steps should be ordered logically',
      ].join('\n');

      const response = await callLLM({
        modelId: 'DeepSeek-V4-Pro',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: trimmed },
        ],
      });

      const jsonMatch = response.content.match(/```json\s*([\s\S]*?)\s*```/);
      const jsonStr = jsonMatch ? jsonMatch[1] : response.content;
      const parsed = JSON.parse(jsonStr);

      const generatedPlan: Plan & { workflowId?: string } = {
        planId: `plan-${Date.now()}`,
        agentId: selectedAgent.id,
        userPrompt: trimmed,
        steps: (parsed.plan || []).map((s: Record<string, unknown>, i: number) => ({
          stepId: (s.stepId as string) || `step-${i + 1}`,
          skillId: (s.skillId as string) || '',
          toolIds: (s.toolIds as string[]) || [],
          description: (s.description as string) || '',
        })),
        createdAt: new Date().toISOString(),
        workflowId: (parsed.workflowId as string) || '',
      };

      setPlan(generatedPlan);
      message.success('Plan generated — planning only, nothing was executed.');
    } catch (e) {
      message.error(`Failed to generate plan: ${(e as Error).message}`);
    } finally {
      setGenerating(false);
    }
  };

  const getSkillName = (skillId: string) => skills.find((s) => s.id === skillId)?.name || skillId;
  const getToolName = (toolId: string) => tools.find((t) => t.id === toolId)?.name || toolId;
  const getWorkflowName = (workflowId: string) => workflows.find((w) => w.id === workflowId)?.name || workflowId;

  const planWithWorkflow = plan as (Plan & { workflowId?: string }) | null;

  return (
    <div className="tester-panel">
      <div className="tester-header">
        <Title level={4}>
          <ExperimentOutlined style={{ color: theme.traceAgent, marginRight: 8 }} />
          Agent Test
        </Title>
        <Text type="secondary">
          Validate an agent's planning behavior — this never calls APIs, executes tools, or sends anything.
        </Text>
      </div>

      <Card title="Configuration" className="tester-config-card">
        <Text strong>Select Agent:</Text>
        <div className="tester-agent-list">
          {agents.length === 0 ? (
            <Text type="secondary">No agents available. Create one in Designer first.</Text>
          ) : (
            agents.map((agent) => (
              <Card
                key={agent.id}
                size="small"
                className={`tester-agent-card ${selectedAgentId === agent.id ? 'selected' : ''}`}
                onClick={() => setSelectedAgentId(agent.id)}
                hoverable
              >
                <Space>
                  <RobotOutlined style={{ color: theme.primary }} />
                  <Text strong>{agent.name}</Text>
                </Space>
                <br />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {agent.description}
                </Text>
                <div style={{ marginTop: 4 }}>
                  <Tag color={theme.traceWorkflow}>{agent.availableWorkflows.length} workflows</Tag>
                  <Tag color={theme.traceSkill}>{agent.availableSkills.length} skills</Tag>
                  <Tag color={theme.traceTool}>{agent.availableTools.length} tools</Tag>
                </div>
              </Card>
            ))
          )}
        </div>

        {selectedAgent && (
          <div className="tester-section">
            <Text strong>Your Prompt:</Text>
            <TextArea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Find order A123 owner and send a reminder email."
              autoSize={{ minRows: 3, maxRows: 6 }}
              disabled={generating}
            />
            <div className="tester-actions">
              <Button
                type="primary"
                icon={<SendOutlined />}
                onClick={handleGenerate}
                loading={generating}
                disabled={!prompt.trim()}
              >
                Generate Plan
              </Button>
            </div>
          </div>
        )}
      </Card>

      {generating && (
        <Card className="tester-result-card">
          <div className="tester-generating">
            <Spin size="large" />
            <Text type="secondary" style={{ marginTop: 16, display: 'block' }}>
              Generating execution plan (planning only)...
            </Text>
          </div>
        </Card>
      )}

      {planWithWorkflow && !generating && (
        <Card
          title={
            <Space>
              <ExperimentOutlined style={{ color: theme.primary }} />
              <span>Execution Plan</span>
              <Tag color={theme.primary}>{planWithWorkflow.steps.length} steps</Tag>
            </Space>
          }
          className="tester-result-card"
        >
          <Text type="secondary">Prompt: {planWithWorkflow.userPrompt}</Text>

          {planWithWorkflow.workflowId && (
            <div style={{ margin: '12px 0' }}>
              <Tag icon={<ApartmentOutlined />} color={theme.traceWorkflow}>
                Workflow: {getWorkflowName(planWithWorkflow.workflowId)}
              </Tag>
            </div>
          )}

          {planWithWorkflow.steps.length === 0 ? (
            <Empty description="No steps in plan" />
          ) : (
            <div className="tester-chain-steps" style={{ marginTop: 12 }}>
              {planWithWorkflow.steps.map((step, index) => (
                <div key={step.stepId} className="tester-section" style={{ marginTop: 0 }}>
                  <Space>
                    <Tag>{index + 1}</Tag>
                    <Tag icon={<ThunderboltOutlined />} color={theme.traceSkill}>
                      {getSkillName(step.skillId)}
                    </Tag>
                    <Text code>{step.skillId}</Text>
                  </Space>
                  <Text>{step.description}</Text>
                  <Space wrap>
                    {step.toolIds.map((tid) => (
                      <Tag key={tid} icon={<ToolOutlined />} color={theme.traceTool}>
                        {getToolName(tid)}
                      </Tag>
                    ))}
                  </Space>
                </div>
              ))}
            </div>
          )}

          <div className="tester-validation">
            <Text strong>Review Checklist (human review — not auto-validated)</Text>
            <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {REVIEW_CHECKLIST.map((item) => (
                <Checkbox
                  key={item}
                  checked={!!checked[item]}
                  onChange={(e) => setChecked((c) => ({ ...c, [item]: e.target.checked }))}
                >
                  {item}
                </Checkbox>
              ))}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
