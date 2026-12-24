import { useEffect, useRef, useState } from 'react';
import { Typography, Spin, Tag, Tree, Button, Space, Card } from 'antd';
import {
  RobotOutlined,
  UserOutlined,
  ApartmentOutlined,
  BranchesOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  CheckOutlined,
  CloseOutlined,
} from '@ant-design/icons';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useChatStore } from '../../store/chatStore';
import type { CallTraceNode, ChatMessage } from '../../types';
import { theme } from '../../theme';
import './ChatArea.css';

const { Text } = Typography;

const nodeTypeConfig: Record<string, { color: string; icon: React.ReactNode; label: string }> = {
  agent: { color: theme.traceAgent, icon: <RobotOutlined />, label: 'Agent' },
  workflow: { color: theme.traceWorkflow, icon: <ApartmentOutlined />, label: 'Workflow' },
  skill: { color: theme.traceSkill, icon: <ThunderboltOutlined />, label: 'Skill' },
  tool: { color: theme.traceTool, icon: <ToolOutlined />, label: 'Tool' },
};

function TraceNodeToTreeData(node: CallTraceNode, key: string): any {
  const config = nodeTypeConfig[node.node_type] || nodeTypeConfig.tool;
  return {
    title: (
      <span>
        <Tag color={config.color} icon={config.icon}>
          {config.label}
        </Tag>
        <Text strong>{node.node_name}</Text>
      </span>
    ),
    key,
    children: node.children?.map((child, i) => TraceNodeToTreeData(child, `${key}-${i}`)) || [],
  };
}

function TraceVisualization({ trace }: { trace: { trace: CallTraceNode[] } }) {
  if (!trace?.trace?.length) return null;

  const treeData = trace.trace.map((node, i) => TraceNodeToTreeData(node, `trace-${i}`));

  return (
    <div className="trace-visualization">
      <div className="trace-header">
        <BranchesOutlined /> Call Trace
      </div>
      <Tree
        treeData={treeData}
        defaultExpandAll
        showLine={{ showLeafIcon: false }}
        selectable={false}
        className="trace-tree"
      />
    </div>
  );
}

export default function ChatArea() {
  const { chats, activeChatId, isStreaming } = useChatStore();
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const activeChat = chats.find((c) => c.id === activeChatId);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeChat?.messages, isStreaming]);

  if (!activeChat) return null;

  return (
    <div className="chat-area">
      {activeChat.messages.length === 0 ? (
        <div className="chat-area-empty">
          <RobotOutlined style={{ fontSize: 48, color: theme.primary, marginBottom: 16 }} />
          <h2>Start a conversation</h2>
          <p>Type your prompt below to get started with the Agent Platform.</p>
        </div>
      ) : (
        <div className="chat-messages">
          {activeChat.messages.map((msg) => (
            <div key={msg.id} className={`message-wrapper ${msg.role}`}>
              <div className="message-avatar">
                {msg.role === 'user' ? <UserOutlined /> : <RobotOutlined />}
              </div>
              <div className="message-body">
                <div className="message-content">
                  {msg.role === 'assistant' ? (
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {msg.content}
                    </ReactMarkdown>
                  ) : (
                    <Text>{msg.content}</Text>
                  )}
                </div>
                {msg.confirmData && (
                  <ConfirmPanel
                    confirmData={msg.confirmData}
                    messageId={msg.id}
                    chatId={activeChat.id}
                  />
                )}
                {msg.trace && <TraceVisualization trace={msg.trace} />}
              </div>
            </div>
          ))}
          {isStreaming && (
            <div className="message-wrapper assistant">
              <div className="message-avatar">
                <RobotOutlined />
              </div>
              <div className="message-body">
                <Spin size="small" /> Thinking...
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
      )}
    </div>
  );
}

/** Confirmation panel rendered when a workflow step needs user approval */
function ConfirmPanel({
  confirmData,
  messageId,
  chatId,
}: {
  confirmData: NonNullable<ChatMessage['confirmData']>;
  messageId: string;
  chatId: string;
}) {
  const [confirmed, setConfirmed] = useState<boolean | null>(null);
  const [expandedPreviews, setExpandedPreviews] = useState<Record<string, boolean>>({});

  const handleConfirm = () => {
    setConfirmed(true);
    confirmData._resolve?.(true);
    // Clear confirmData from the message
    useChatStore.setState((state) => ({
      chats: state.chats.map((c) => {
        if (c.id !== chatId) return c;
        return {
          ...c,
          messages: c.messages.map((m) =>
            m.id === messageId ? { ...m, confirmData: undefined } : m
          ),
        };
      }),
    }));
  };

  const handleCancel = () => {
    setConfirmed(false);
    confirmData._resolve?.(false);
    // Clear confirmData from the message
    useChatStore.setState((state) => ({
      chats: state.chats.map((c) => {
        if (c.id !== chatId) return c;
        return {
          ...c,
          messages: c.messages.map((m) =>
            m.id === messageId ? { ...m, confirmData: undefined } : m
          ),
        };
      }),
    }));
  };

  const togglePreview = (templateCode: string) => {
    setExpandedPreviews((prev) => ({
      ...prev,
      [templateCode]: !prev[templateCode],
    }));
  };

  if (confirmed !== null) {
    return (
      <div style={{ marginTop: 12 }}>
        <Tag color={confirmed ? 'green' : 'red'}>
          {confirmed ? '✅ 已确认' : '❌ 已取消'}
        </Tag>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 16, border: '1px solid #d9d9d9', borderRadius: 8, padding: 16, background: '#fafafa' }}>
      <div style={{ fontWeight: 600, marginBottom: 12, fontSize: 14 }}>
        📄 模板数据预览 — 请确认以下 {confirmData.htmlPreviews.length} 个模板的 HTML 内容
      </div>

      {confirmData.htmlPreviews.map((preview) => {
        const isExpanded = expandedPreviews[preview.templateCode] ?? true;
        return (
          <Card
            key={preview.templateCode}
            size="small"
            style={{ marginBottom: 12 }}
            title={
              <span
                style={{ cursor: 'pointer', userSelect: 'none' }}
                onClick={() => togglePreview(preview.templateCode)}
              >
                {isExpanded ? '▼' : '▶'} {preview.templateCode}
              </span>
            }
          >
            {isExpanded && (
              <iframe
                srcDoc={preview.html}
                style={{
                  width: '100%',
                  height: 300,
                  border: '1px solid #e8e8e8',
                  borderRadius: 4,
                }}
                title={`Preview: ${preview.templateCode}`}
                sandbox="allow-same-origin"
              />
            )}
          </Card>
        );
      })}

      <Space style={{ marginTop: 12 }}>
        <Button type="primary" icon={<CheckOutlined />} onClick={handleConfirm}>
          确认，继续提交
        </Button>
        <Button danger icon={<CloseOutlined />} onClick={handleCancel}>
          取消
        </Button>
      </Space>
    </div>
  );
}
