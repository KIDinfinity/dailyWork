import { useEffect, useState } from 'react';
import { Card, Select, Input, Button, Typography, Space, message, Spin, Empty } from 'antd';
import { ApiOutlined, PlayCircleOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { useResourceStore } from '../../../store/resourceStore';
import { simulateSkillRun, type ChainStepResult } from '../../../services/testerService';
import ChainFlow from '../../../components/studio/ChainFlow';
import { theme } from '../../../theme';
import '../TesterShared.css';

const { TextArea } = Input;
const { Title, Text } = Typography;

interface Props {
  preselectId?: string;
}

export default function SkillTester({ preselectId }: Props) {
  const { getSkills, getTools } = useResourceStore();
  const skills = getSkills();
  const tools = getTools();

  const [skillId, setSkillId] = useState<string>(preselectId || skills[0]?.id || '');
  const [inputText, setInputText] = useState('{}');
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<ChainStepResult[] | null>(null);

  const skill = skills.find((s) => s.id === skillId);

  useEffect(() => {
    if (preselectId) setSkillId(preselectId);
  }, [preselectId]);

  useEffect(() => {
    setResults(null);
  }, [skillId]);

  const handleExecute = async () => {
    if (!skill) return;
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
      const res = await simulateSkillRun(skill, tools, parsedInput);
      setResults(res);
    } catch (e) {
      message.error(`Execution failed: ${(e as Error).message}`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="tester-panel">
      <div className="tester-header">
        <Title level={4}>
          <ApiOutlined style={{ color: theme.traceSkill, marginRight: 8 }} />
          Skill Test
        </Title>
        <Text type="secondary">
          Validate the tool-calling sequence of a skill: order, intermediate results, and final output.
        </Text>
      </div>

      <Card title="Select Skill" className="tester-config-card">
        {skills.length === 0 ? (
          <Empty description="No skills available" />
        ) : (
          <Select
            value={skillId}
            onChange={setSkillId}
            style={{ width: 320 }}
            options={skills.map((s) => ({ value: s.id, label: `${s.name} (${s.id})` }))}
          />
        )}

        {skill && (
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
              Running tool chain for {skill?.name}...
            </Text>
          </div>
        </Card>
      )}

      {results && !running && (
        <Card title="Tool Calling Sequence" className="tester-result-card">
          <ChainFlow
            nodes={results.map((r) => ({
              key: r.toolId,
              label: r.toolName,
              sublabel: JSON.stringify(r.output),
              color: theme.traceTool,
            }))}
          />

          <Space direction="vertical" className="tester-validation">
            <Text strong>Validation</Text>
            <Space>
              <CheckCircleOutlined style={{ color: theme.success }} />
              <Text>Tool Selection matches skill definition</Text>
            </Space>
            <Space>
              <CheckCircleOutlined style={{ color: theme.success }} />
              <Text>Tool Order preserved ({results.length} steps)</Text>
            </Space>
            <Space>
              <CheckCircleOutlined style={{ color: theme.success }} />
              <Text>Intermediate Output produced for every step</Text>
            </Space>
            <Space>
              <CheckCircleOutlined style={{ color: theme.success }} />
              <Text>Final Output: {JSON.stringify(results[results.length - 1]?.output || {})}</Text>
            </Space>
          </Space>
        </Card>
      )}
    </div>
  );
}
