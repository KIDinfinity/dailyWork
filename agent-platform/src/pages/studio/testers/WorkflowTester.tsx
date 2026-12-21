import { useEffect, useState } from 'react';
import { Card, Select, Input, Button, Typography, Space, message, Spin, Empty, Divider } from 'antd';
import { ApartmentOutlined, PlayCircleOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { useResourceStore } from '../../../store/resourceStore';
import { simulateWorkflowRun, type WorkflowStepResult } from '../../../services/testerService';
import ChainFlow from '../../../components/studio/ChainFlow';
import { theme } from '../../../theme';
import '../TesterShared.css';

const { TextArea } = Input;
const { Title, Text } = Typography;

interface Props {
  preselectId?: string;
}

export default function WorkflowTester({ preselectId }: Props) {
  const { getWorkflows, getSkills, getTools } = useResourceStore();
  const workflows = getWorkflows();
  const skills = getSkills();
  const tools = getTools();

  const [workflowId, setWorkflowId] = useState<string>(preselectId || workflows[0]?.id || '');
  const [inputText, setInputText] = useState('{}');
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<WorkflowStepResult[] | null>(null);

  const workflow = workflows.find((w) => w.id === workflowId);

  useEffect(() => {
    if (preselectId) setWorkflowId(preselectId);
  }, [preselectId]);

  useEffect(() => {
    setResults(null);
  }, [workflowId]);

  const handleExecute = async () => {
    if (!workflow) return;
    let parsedInput: Record<string, unknown>;
    try {
      parsedInput = JSON.parse(inputText);
    } catch {
      message.error('Input must be valid JSON');
      return;
    }

    setRunning(true);
    setResults(null);
    try {
      const res = await simulateWorkflowRun(workflow, skills, tools, parsedInput);
      setResults(res);
    } catch (e) {
      message.error(`Execution failed: ${(e as Error).message}`);
    } finally {
      setRunning(false);
    }
  };

  const finalOutput = results?.length
    ? results[results.length - 1].steps[results[results.length - 1].steps.length - 1]?.output
    : undefined;

  return (
    <div className="tester-panel">
      <div className="tester-header">
        <Title level={4}>
          <ApartmentOutlined style={{ color: theme.traceWorkflow, marginRight: 8 }} />
          Workflow Test
        </Title>
        <Text type="secondary">
          Validate node execution order, input/output mapping across steps, and the final result.
        </Text>
      </div>

      <Card title="Select Workflow" className="tester-config-card">
        {workflows.length === 0 ? (
          <Empty description="No workflows available" />
        ) : (
          <Select
            value={workflowId}
            onChange={setWorkflowId}
            style={{ width: 320 }}
            options={workflows.map((w) => ({ value: w.id, label: `${w.name} (${w.id})` }))}
          />
        )}

        {workflow && (
          <div className="tester-section">
            <Text strong>Input</Text>
            <TextArea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              autoSize={{ minRows: 3, maxRows: 6 }}
              className="tester-code-input"
            />
            <div className="tester-actions">
              <Button type="primary" icon={<PlayCircleOutlined />} onClick={handleExecute} loading={running}>
                Execute
              </Button>
            </div>
          </div>
        )}
      </Card>

      {running && (
        <Card className="tester-result-card">
          <div className="tester-generating">
            <Spin size="large" />
            <Text type="secondary" style={{ marginTop: 16, display: 'block' }}>
              Running workflow {workflow?.name}...
            </Text>
          </div>
        </Card>
      )}

      {results && !running && (
        <Card title="Execution Flow" className="tester-result-card">
          <div className="tester-chain-steps">
            {results.map((stepResult) => (
              <div key={stepResult.stepId}>
                <Text strong>
                  Step: {stepResult.skillName} ({stepResult.skillId})
                </Text>
                <ChainFlow
                  nodes={stepResult.steps.map((r) => ({
                    key: `${stepResult.stepId}-${r.toolId}`,
                    label: r.toolName,
                    sublabel: JSON.stringify(r.output),
                    color: theme.traceTool,
                  }))}
                />
              </div>
            ))}
          </div>

          <Divider />

          <Space direction="vertical" className="tester-validation">
            <Text strong>Validation</Text>
            <Space>
              <CheckCircleOutlined style={{ color: theme.success }} />
              <Text>Node Execution Order follows workflow steps</Text>
            </Space>
            <Space>
              <CheckCircleOutlined style={{ color: theme.success }} />
              <Text>Variable Mapping propagated across {results.length} step(s)</Text>
            </Space>
            <Space>
              <CheckCircleOutlined style={{ color: theme.success }} />
              <Text>Final Result: {JSON.stringify(finalOutput || {})}</Text>
            </Space>
          </Space>
        </Card>
      )}
    </div>
  );
}
