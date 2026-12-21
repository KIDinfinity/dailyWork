import { useEffect, useState } from 'react';
import { Card, Select, Input, Button, Typography, Space, Tag, message, Spin, Empty, Descriptions, Divider, Collapse } from 'antd';
import { ThunderboltOutlined, PlayCircleOutlined, CheckCircleOutlined, CloseCircleOutlined, InfoCircleOutlined, ExportOutlined } from '@ant-design/icons';
import { useResourceStore } from '../../../store/resourceStore';
import { simulateToolCall } from '../../../services/testerService';
import { theme } from '../../../theme';
import '../TesterShared.css';

const { TextArea } = Input;
const { Title, Text, Paragraph } = Typography;

interface Props {
  /** Pre-select a tool (e.g. jumped here from the Assets "Test" action). */
  preselectId?: string;
}

/**
 * Parse a schema value string into { type, description }.
 * Handles two formats:
 *   1. Simple: "string" → { type: "string", description: "" }
 *   2. Descriptive: "string (required) — Jira ticket key" → { type: "string (required)", description: "Jira ticket key" }
 */
function parseSchemaValue(raw: string): { type: string; description: string } {
  const emDashIdx = raw.indexOf(' — ');
  if (emDashIdx === -1) return { type: raw, description: '' };
  return {
    type: raw.slice(0, emDashIdx).trim(),
    description: raw.slice(emDashIdx + 3).trim(),
  };
}

export default function ToolTester({ preselectId }: Props) {
  const { getTools } = useResourceStore();
  const tools = getTools();

  const [toolId, setToolId] = useState<string>(preselectId || tools[0]?.id || '');
  const [inputText, setInputText] = useState('{}');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ output: Record<string, unknown>; durationMs: number; schemaMatches: boolean; realBackend: boolean } | null>(null);

  const tool = tools.find((t) => t.id === toolId);

  useEffect(() => {
    if (preselectId) setToolId(preselectId);
  }, [preselectId]);

  useEffect(() => {
    if (tool) {
      const sample: Record<string, string> = {};
      Object.keys(tool.inputSchema || {}).forEach((k) => (sample[k] = ''));
      setInputText(JSON.stringify(sample, null, 2));
    }
    setResult(null);
  }, [toolId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleExecute = async () => {
    if (!tool) return;
    let parsedInput: Record<string, unknown>;
    try {
      parsedInput = JSON.parse(inputText);
    } catch {
      message.error('Input must be valid JSON');
      return;
    }

    setRunning(true);
    setResult(null);
    try {
      const res = await simulateToolCall(tool, parsedInput);
      setResult(res);
    } catch (e) {
      message.error(`Execution failed: ${(e as Error).message}`);
    } finally {
      setRunning(false);
    }
  };

  const inputEntries = tool ? Object.entries(tool.inputSchema || {}) : [];
  const outputEntries = tool ? Object.entries(tool.outputSchema || {}) : [];

  return (
    <div className="tester-panel">
      <div className="tester-header">
        <Title level={4}>
          <ThunderboltOutlined style={{ color: theme.traceTool, marginRight: 8 }} />
          Tool Test
        </Title>
        <Text type="secondary">
          Select a tool, review its parameters and expected output, provide input, and execute it.
        </Text>
      </div>

      <Card title="Select Tool" className="tester-config-card">
        {tools.length === 0 ? (
          <Empty description="No tools available" />
        ) : (
          <Select
            value={toolId}
            onChange={setToolId}
            style={{ width: 320 }}
            options={tools.map((t) => ({ value: t.id, label: `${t.name} (${t.id})` }))}
          />
        )}

        {tool && (
          <>
            {/* ── Tool description ── */}
            <Paragraph type="secondary" style={{ margin: 0 }}>
              <InfoCircleOutlined style={{ marginRight: 6 }} />
              {tool.description}
            </Paragraph>

            {/* ── Collapsible schema docs ── */}
            <Collapse
              ghost
              size="small"
              className="tester-schema-collapse"
              items={[
                {
                  key: 'input',
                  label: (
                    <Space>
                      <span>📥 Input Parameters</span>
                      <Tag color="blue">{inputEntries.length} params</Tag>
                    </Space>
                  ),
                  children: inputEntries.length === 0 ? (
                    <Text type="secondary">This tool takes no input parameters.</Text>
                  ) : (
                    <Descriptions column={1} size="small" bordered>
                      {inputEntries.map(([key, rawValue]) => {
                        const { type, description } = parseSchemaValue(rawValue);
                        return (
                          <Descriptions.Item key={key} label={<Text code>{key}</Text>}>
                            <Space direction="vertical" size={0}>
                              <Tag color="geekblue">{type}</Tag>
                              {description && <Text type="secondary">{description}</Text>}
                            </Space>
                          </Descriptions.Item>
                        );
                      })}
                    </Descriptions>
                  ),
                },
                {
                  key: 'output',
                  label: (
                    <Space>
                      <span>📤 Output Fields</span>
                      <Tag color="green">{outputEntries.length} fields</Tag>
                    </Space>
                  ),
                  children: outputEntries.length === 0 ? (
                    <Text type="secondary">This tool produces no output fields.</Text>
                  ) : (
                    <Descriptions column={1} size="small" bordered>
                      {outputEntries.map(([key, rawValue]) => {
                        const { type, description } = parseSchemaValue(rawValue);
                        return (
                          <Descriptions.Item key={key} label={<Text code>{key}</Text>}>
                            <Space direction="vertical" size={0}>
                              <Tag color="green">{type}</Tag>
                              {description && <Text type="secondary">{description}</Text>}
                            </Space>
                          </Descriptions.Item>
                        );
                      })}
                    </Descriptions>
                  ),
                },
              ]}
            />

            <Divider style={{ margin: '4px 0' }} />

            {/* ── Input editor ── */}
            <div className="tester-section">
              <Text strong>Test Input (JSON)</Text>
              <TextArea
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                autoSize={{ minRows: 3, maxRows: 8 }}
                className="tester-code-input"
              />
              <div className="tester-actions">
                <Button type="primary" icon={<PlayCircleOutlined />} onClick={handleExecute} loading={running}>
                  Execute
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {running && (
        <Card className="tester-result-card">
          <div className="tester-generating">
            <Spin size="large" />
            <Text type="secondary" style={{ marginTop: 16, display: 'block' }}>
              Executing {tool?.name}...
            </Text>
          </div>
        </Card>
      )}

      {result && !running && (
        <Card
          title={
            <Space>
              <ExportOutlined />
              <span>Output</span>
              <Tag color={result.realBackend ? 'green' : 'orange'}>
                {result.realBackend ? 'Real API' : 'LLM Simulated'}
              </Tag>
            </Space>
          }
          className="tester-result-card"
        >
          <pre className="tester-code-output">{JSON.stringify(result.output, null, 2)}</pre>

          <Space direction="vertical" className="tester-validation">
            <Text strong>Validation</Text>
            <Space>
              <CheckCircleOutlined style={{ color: theme.success }} />
              <Text>Success</Text>
            </Space>
            <Space>
              <CheckCircleOutlined style={{ color: theme.success }} />
              <Text>Response Time: {result.durationMs}ms</Text>
            </Space>
            <Space>
              {result.schemaMatches ? (
                <CheckCircleOutlined style={{ color: theme.success }} />
              ) : (
                <CloseCircleOutlined style={{ color: theme.error }} />
              )}
              <Text>Output Schema {result.schemaMatches ? 'Matches' : 'Mismatch'}</Text>
            </Space>
            <Space>
              <CheckCircleOutlined style={{ color: theme.success }} />
              <Text>Output Content Received</Text>
            </Space>
          </Space>
        </Card>
      )}
    </div>
  );
}
