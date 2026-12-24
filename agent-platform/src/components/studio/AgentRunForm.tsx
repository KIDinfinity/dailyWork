import { useState, useEffect } from 'react';
import { Form, Input, Select, Button, Checkbox, Alert, Collapse, Typography, Space, Spin } from 'antd';
import { PlayCircleOutlined } from '@ant-design/icons';
import type { AgentResource } from '../../types';
import { runEmailAgentPreflight, type RunStepResult, type EmailAgentRunInput } from '../../services/emailAgentRunner';

const { Text, Paragraph } = Typography;

interface Props {
  agent: AgentResource;
}

/**
 * Fetch the list of project directories under /Users/226838/Documents/company/
 * for the dynamic repo multi-select.
 */
async function fetchRepoOptions(): Promise<{ value: string; label: string }[]> {
  try {
    const resp = await fetch('/api/email-agent/tool', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolId: 'fs-list-dir', input: { path: '/Users/226838/Documents/company' } }),
    });
    const result = await resp.json();
    if (result.success && result.data?.entries) {
      return result.data.entries
        .filter((e: any) => e.isDirectory && !e.name.startsWith('.'))
        .map((e: any) => ({ value: e.path, label: e.name }));
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * Renders a validated input form generated from `agent.inputFields` and, for
 * agents with a real runner wired up (currently just email-agent), executes
 * the real (non-simulated) preflight steps against the live tool endpoint —
 * no LLM involved, so results reflect the actual repo/filesystem state.
 */
export default function AgentRunForm({ agent }: Props) {
  const [form] = Form.useForm();
  const [confirmed, setConfirmed] = useState(false);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<RunStepResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dynamicRepoOptions, setDynamicRepoOptions] = useState<{ value: string; label: string }[]>([]);

  const fields = agent.inputFields || [];
  const hasRunner = agent.id === 'email-agent';
  const hasDynamicOptions = fields.some((f) => f.dynamicOptions);

  useEffect(() => {
    if (hasDynamicOptions) {
      fetchRepoOptions().then(setDynamicRepoOptions);
    }
  }, [hasDynamicOptions]);

  const handleRun = async () => {
    setError(null);
    try {
      const values = await form.validateFields();
      setSteps([]);
      setRunning(true);
      await runEmailAgentPreflight(values as EmailAgentRunInput, (step) => {
        setSteps((prev) => [...prev, step]);
      });
    } catch (e: any) {
      if (e?.errorFields) return; // antd validation error — already shown inline
      setError(e?.message || String(e));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div>
      <Paragraph type="secondary" style={{ marginBottom: 20 }}>
        {agent.description}
      </Paragraph>

      <Form form={form} layout="vertical">
        {fields.map((f) => {
          if (f.type === 'select') {
            const options = f.dynamicOptions
              ? dynamicRepoOptions
              : (f.options || []).map((o) => ({ value: o, label: o }));
            return (
              <Form.Item
                key={f.name}
                name={f.name}
                label={f.label}
                initialValue={f.multiple ? (f.default ? [f.default] : []) : f.default}
                rules={f.required ? [{ required: true, message: `${f.label} is required` }] : []}
                extra={f.description}
              >
                <Select
                  mode={f.multiple ? 'multiple' : undefined}
                  options={options}
                  placeholder={`Select ${f.label}`}
                  loading={f.dynamicOptions && dynamicRepoOptions.length === 0}
                />
              </Form.Item>
            );
          }

          if (f.type === 'tags') {
            return (
              <Form.Item
                key={f.name}
                name={f.name}
                label={f.label}
                initialValue={f.default ? [f.default] : []}
                rules={f.required ? [{ required: true, message: `${f.label} is required` }] : []}
                extra={f.description}
              >
                <Select
                  mode="tags"
                  placeholder={`Type and press Enter to add ${f.label}`}
                  tokenSeparators={[',', ' ']}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            );
          }

          if (f.type === 'textarea') {
            return (
              <Form.Item
                key={f.name}
                name={f.name}
                label={f.label}
                initialValue={f.default}
                rules={f.required ? [{ required: true, message: `${f.label} is required` }] : []}
                extra={f.description}
              >
                <Input.TextArea rows={4} placeholder={f.label} />
              </Form.Item>
            );
          }

          return (
            <Form.Item
              key={f.name}
              name={f.name}
              label={f.label}
              initialValue={f.default}
              rules={f.required ? [{ required: true, message: `${f.label} is required` }] : []}
              extra={f.description}
            >
              <Input placeholder={f.label} />
            </Form.Item>
          );
        })}
      </Form>

      {hasRunner && (
        <>
          <Checkbox checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} style={{ marginBottom: 16 }}>
            我确认可以对真实的 email-template 仓库执行 <Text code>git checkout</Text> / <Text code>git pull</Text>
            （不会 push，也不会写入/修改任何模板内容）
          </Checkbox>
          <br />
          <Button
            type="primary"
            icon={<PlayCircleOutlined />}
            disabled={!confirmed}
            loading={running}
            onClick={handleRun}
          >
            Run Preflight
          </Button>
          <Paragraph type="secondary" style={{ marginTop: 8, fontSize: 12 }}>
            只执行安全的前置步骤：同步分支 → 解析 Word 需求 → 解析目标路径 → 检查目标/baseTemplate 文件是否已存在。
            真正的模板内容撰写/diff 需要人工 review 后再手动进行，不在这里自动完成。
          </Paragraph>
        </>
      )}
      {!hasRunner && (
        <Alert
          type="info"
          showIcon
          message="该 agent 还没有接入真实 runner"
          description="当前只有 email-agent 接入了真实（非模拟）的执行逻辑。其它 agent 请到 Tester 模块做 LLM 模拟测试。"
        />
      )}

      {error && <Alert type="error" showIcon message={error} style={{ marginTop: 16 }} />}

      {steps.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <Text strong>执行结果</Text>
          <Space direction="vertical" style={{ width: '100%', marginTop: 8 }}>
            {steps.map((s, i) => (
              <Alert
                key={i}
                type={s.success ? 'success' : 'error'}
                showIcon
                message={`${s.step} (${s.toolId})`}
                description={
                  <>
                    <div>{s.summary}</div>
                    {s.data !== undefined && (
                      <Collapse
                        size="small"
                        ghost
                        items={[
                          {
                            key: 'raw',
                            label: 'Raw output',
                            children: <pre style={{ maxHeight: 240, overflow: 'auto', margin: 0 }}>{JSON.stringify(s.data, null, 2)}</pre>,
                          },
                        ]}
                      />
                    )}
                  </>
                }
              />
            ))}
          </Space>
        </div>
      )}
      {running && steps.length === 0 && <Spin style={{ marginTop: 16 }} />}
    </div>
  );
}
