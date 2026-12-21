import { useEffect, useRef } from 'react';
import { Typography, Spin, Tag, Tree } from 'antd';
import {
  RobotOutlined,
  UserOutlined,
  ApartmentOutlined,
  BranchesOutlined,
  ThunderboltOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useChatStore } from '../../store/chatStore';
import type { CallTraceNode } from '../../types';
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
