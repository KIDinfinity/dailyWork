import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Input, Checkbox, Button, Space, Tag, Tooltip, Select, message, Dropdown, Modal, Form } from 'antd';
import { SendOutlined, StopOutlined, FolderOutlined, FolderOpenOutlined, SettingOutlined, DownOutlined, RightOutlined, ApiOutlined, ThunderboltOutlined, ToolOutlined, ApartmentOutlined } from '@ant-design/icons';
import { useChatStore } from '../../store/chatStore';
import { runAgent } from '../../services/agentService';
import { useResourceStore } from '../../store/resourceStore';
import { getProvidersWithModels, type ProviderWithModels } from '../../services/configService';
import { testModelConnectivity } from '../../services/llmService';
import { executeToolsInPrompt } from '../../services/toolService';
import type { ChatMessage, Resource, Tool, Workflow, AgentResource } from '../../types';
import { v4 as uuidv4 } from 'uuid';
import './ChatInput.css';

const { TextArea } = Input;

const WORKING_DIR_STORAGE_KEY = 'agent-platform-working-dir';
const WORKING_DIR_HISTORY_KEY = 'agent-platform-working-dir-history';
const MAX_HISTORY = 10;

/**
 * Match a user prompt to a specific (non-default) agent based on keyword heuristics.
 * Returns the matched agent, or undefined if no specific agent matches.
 * When no specific agent matches, the caller should fall back to the default agent.
 */
function matchAgent(
  prompt: string,
  agents: Resource[]
): Resource | undefined {
  const lower = prompt.toLowerCase();

  // Normal agent keywords (i18n, update-template, cherry-pick, etc.)
  const normalAgent = agents.find((a) => a.id === 'normal-agent');
  if (normalAgent) {
    if (
      lower.includes('i18n') ||
      lower.includes('国际化') ||
      lower.includes('多语言') ||
      lower.includes('liquidbase') ||
      lower.includes('misc_dict') ||
      lower.includes('update-template') ||
      lower.includes('update template') ||
      lower.includes('email-template') ||
      lower.includes('email template') ||
      lower.includes('模板') ||
      lower.includes('template') ||
      lower.includes('cherry-pick') ||
      lower.includes('cherry pick') ||
      lower.includes('branch-checkout') ||
      lower.includes('branch checkout')
    ) {
      return normalAgent;
    }
  }

  // Story agent keywords
  const storyAgent = agents.find((a) => a.id === 'story-agent');
  if (storyAgent) {
    if (
      lower.includes('story') ||
      lower.includes('design') ||
      lower.includes('review') ||
      lower.includes('jira') ||
      lower.includes('requirement') ||
      lower.includes('需求') ||
      lower.includes('设计') ||
      lower.includes('评审') ||
      lower.includes('审查')
    ) {
      return storyAgent;
    }
  }

  // Support agent keywords
  const supportAgent = agents.find((a) => a.id === 'support-agent');
  if (supportAgent) {
    if (
      lower.includes('order') ||
      lower.includes('customer') ||
      lower.includes('support') ||
      lower.includes('query user') ||
      lower.includes('send email')
    ) {
      return supportAgent;
    }
  }

  // Email agent keywords
  const emailAgent = agents.find((a) => a.id === 'email-agent');
  if (emailAgent) {
    if (
      lower.includes('email template') ||
      lower.includes('attachment template') ||
      lower.includes('template code') ||
      lower.includes('word document') ||
      lower.includes('.docx')
    ) {
      return emailAgent;
    }
  }

  // No specific agent matched — caller will use default agent
  return undefined;
}

export default function ChatInput() {
  const [prompt, setPrompt] = useState('');
  const [workingDir, setWorkingDir] = useState(() => {
    return localStorage.getItem(WORKING_DIR_STORAGE_KEY) || '';
  });
  const [dirInput, setDirInput] = useState(workingDir);
  const [dirHistory, setDirHistory] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(WORKING_DIR_HISTORY_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [providersWithModels, setProvidersWithModels] = useState<ProviderWithModels[]>([]);
  const [testingModel, setTestingModel] = useState(false);
  const textAreaRef = useRef<any>(null);
  const historyIndexRef = useRef(-1);
  const abortControllerRef = useRef<AbortController | null>(null);

  const {
    activeChatId,
    detailLogEnabled,
    setDetailLogEnabled,
    downloadLogEnabled,
    setDownloadLogEnabled,
    isStreaming,
    setIsStreaming,
    addMessage,
    getMessageSequence,
    chats,
    overrideProviderName,
    overrideModelId,
    setModelOverride,
  } = useChatStore();

  const { resources } = useResourceStore();

  useEffect(() => {
    getProvidersWithModels().then(setProvidersWithModels).catch(() => setProvidersWithModels([]));
  }, []);

  const selectedProvider = providersWithModels.find((p) => p.name === overrideProviderName);
  const modelOptionsForProvider = selectedProvider?.models || [];

  const handleTestOverrideModel = async () => {
    if (!overrideModelId) return;
    setTestingModel(true);
    try {
      const result = await testModelConnectivity(overrideModelId);
      if (result.ok) {
        message.success(`✅ ${overrideModelId} is reachable (${result.durationMs}ms)`);
      } else {
        message.error(`❌ ${overrideModelId} failed: ${result.message}`);
      }
    } finally {
      setTestingModel(false);
    }
  };

  // Slash-command suggestion state (tools + workflows)
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashQuery, setSlashQuery] = useState('');
  const [cursorPos, setCursorPos] = useState(0);

  // Workflow form modal state
  const [workflowFormOpen, setWorkflowFormOpen] = useState(false);
  const [selectedWorkflow, setSelectedWorkflow] = useState<Workflow | null>(null);
  const [workflowForm] = Form.useForm();

  // Get available tools and workflows for slash-command suggestions
  const availableTools = useMemo(() => {
    return resources.filter((r): r is Tool => r.type === 'tool');
  }, [resources]);

  const availableWorkflows = useMemo(() => {
    return resources.filter((r): r is Workflow => r.type === 'workflow');
  }, [resources]);

  // Get available agents for resolving inputFields
  const availableAgents = useMemo(() => {
    return resources.filter((r): r is AgentResource => r.type === 'agent');
  }, [resources]);

  // Filter tools + workflows based on slash query
  const filteredSlashItems = useMemo(() => {
    const allItems = [
      ...availableWorkflows.map((w) => ({ type: 'workflow' as const, data: w })),
      ...availableTools.map((t) => ({ type: 'tool' as const, data: t })),
    ];
    if (!slashQuery) return allItems;
    const q = slashQuery.toLowerCase();
    return allItems.filter(
      (item) =>
        item.data.id.toLowerCase().includes(q) ||
        item.data.name.toLowerCase().includes(q) ||
        item.data.description.toLowerCase().includes(q)
    );
  }, [availableTools, availableWorkflows, slashQuery]);

  // Detect slash command trigger
  const handlePromptChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setPrompt(value);

    // Reset history navigation when user manually types
    historyIndexRef.current = -1;

    // Check if we just typed a slash
    const pos = e.target.selectionStart || 0;
    setCursorPos(pos);

    // Look for the most recent '/' that hasn't been followed by a space (i.e., still typing a command)
    const textBeforeCursor = value.slice(0, pos);
    const lastSlashIdx = textBeforeCursor.lastIndexOf('/');

    if (lastSlashIdx !== -1) {
      const afterSlash = textBeforeCursor.slice(lastSlashIdx + 1);
      // Only show suggestions if the slash is at the start of input or preceded by whitespace,
      // and the text after slash doesn't contain whitespace (still typing the command)
      const charBeforeSlash = lastSlashIdx > 0 ? textBeforeCursor[lastSlashIdx - 1] : ' ';
      if (
        (charBeforeSlash === ' ' || lastSlashIdx === 0) &&
        !afterSlash.includes(' ') &&
        !afterSlash.includes('\n')
      ) {
        setSlashQuery(afterSlash);
        setSlashOpen(true);
        return;
      }
    }
    setSlashOpen(false);
    setSlashQuery('');
  }, []);

  // Insert a tool reference into the prompt
  const handleSelectTool = useCallback((tool: Tool) => {
    const textBeforeCursor = prompt.slice(0, cursorPos);
    const textAfterCursor = prompt.slice(cursorPos);
    const lastSlashIdx = textBeforeCursor.lastIndexOf('/');

    if (lastSlashIdx !== -1) {
      const beforeSlash = textBeforeCursor.slice(0, lastSlashIdx);
      const toolRef = `/${tool.id} `;
      const newPrompt = beforeSlash + toolRef + textAfterCursor;
      setPrompt(newPrompt);
      setSlashOpen(false);
      setSlashQuery('');

      // Focus back on textarea and set cursor after the inserted tool ref
      setTimeout(() => {
        if (textAreaRef.current) {
          const newPos = beforeSlash.length + toolRef.length;
          textAreaRef.current.focus();
          textAreaRef.current.resizableTextArea?.textArea?.setSelectionRange?.(newPos, newPos);
        }
      }, 0);
    }
  }, [prompt, cursorPos]);

  // Handle workflow selection from slash — open form modal
  const handleSelectWorkflow = useCallback((workflow: Workflow) => {
    setSlashOpen(false);
    setSlashQuery('');
    setSelectedWorkflow(workflow);
    workflowForm.resetFields();

    // Find the agent that owns this workflow to get its inputFields
    const owningAgent = availableAgents.find(
      (a) => a.availableWorkflows?.includes(workflow.id)
    );

    // Set default values from the agent's inputFields
    if (owningAgent?.inputFields) {
      const defaults: Record<string, any> = {};
      owningAgent.inputFields.forEach((f) => {
        if (f.default !== undefined) {
          defaults[f.name] = f.default;
        }
      });
      workflowForm.setFieldsValue(defaults);
    }

    setWorkflowFormOpen(true);
  }, [availableAgents, workflowForm]);

  // Handle workflow form submission
  const handleWorkflowFormSubmit = useCallback(() => {
    workflowForm.validateFields().then((values) => {
      setWorkflowFormOpen(false);

      // Build a prompt from the form values
      const parts: string[] = [];
      if (selectedWorkflow) {
        parts.push(`/${selectedWorkflow.id}`);
      }

      // If msg is empty, the agent will auto-generate it from Jira title
      const msgValue = values.msg;
      const hasMsg = msgValue && String(msgValue).trim().length > 0;

      // Include workflow ID so agentService can use workflow's predefined steps
      if (selectedWorkflow) {
        parts.push(`workflow:${selectedWorkflow.id}`);
      }

      Object.entries(values).forEach(([key, value]) => {
        if (key === 'workflow') return; // skip workflow selector itself
        if (key === 'msg' && !hasMsg) return; // skip empty msg — agent will auto-generate
        if (value !== undefined && value !== null && value !== '') {
          parts.push(`${key}:${value}`);
        }
      });

      // If msg is empty, add a hint for the agent to auto-generate
      if (!hasMsg) {
        parts.push('autoMsg:true');
      }

      const constructedPrompt = parts.join(' ');
      setPrompt(constructedPrompt);

      // Auto-send after a short delay
      setTimeout(() => {
        if (textAreaRef.current) {
          textAreaRef.current.focus();
        }
      }, 100);
    }).catch(() => {
      // validation failed — form shows errors inline
    });
  }, [selectedWorkflow, workflowForm]);

  // Get the inputFields for the selected workflow's owning agent, filtered by workflowId
  const workflowFormFields = useMemo(() => {
    if (!selectedWorkflow) return [];
    const owningAgent = availableAgents.find(
      (a) => a.availableWorkflows?.includes(selectedWorkflow.id)
    );
    const allFields = owningAgent?.inputFields || [];
    // Filter: show fields that either have no workflowId (shared) or match the selected workflow
    // When a workflow is already selected, hide the workflow selector field
    return allFields.filter(
      (f) => {
        if (f.name === 'workflow' && selectedWorkflow) return false;
        return !f.workflowId || f.workflowId === selectedWorkflow.id;
      }
    );
  }, [selectedWorkflow, availableAgents]);

  // Build dropdown menu items for slash suggestions (tools + workflows)
  const slashMenuItems = useMemo(() => {
    if (filteredSlashItems.length === 0) {
      return [
        {
          key: 'no-items',
          label: <span style={{ color: '#999' }}>No matching tools or workflows</span>,
          disabled: true,
        },
      ];
    }
    return filteredSlashItems.map((item) => {
      if (item.type === 'workflow') {
        const wf = item.data as Workflow;
        return {
          key: `wf-${wf.id}`,
          label: (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ApartmentOutlined style={{ color: '#52c41a' }} />
              <div>
                <div style={{ fontWeight: 500 }}>/{wf.id} <Tag color="green" style={{ fontSize: 10, lineHeight: '16px', marginLeft: 4 }}>workflow</Tag></div>
                <div style={{ fontSize: 12, color: '#999' }}>{wf.description}</div>
              </div>
            </div>
          ),
          onClick: () => handleSelectWorkflow(wf as Workflow),
        };
      }
      const tool = item.data as Tool;
      return {
        key: `tool-${tool.id}`,
        label: (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ToolOutlined style={{ color: '#1677ff' }} />
            <div>
              <div style={{ fontWeight: 500 }}>/{tool.id}</div>
              <div style={{ fontSize: 12, color: '#999' }}>{tool.description}</div>
            </div>
          </div>
        ),
        onClick: () => handleSelectTool(tool),
      };
    });
  }, [filteredSlashItems, handleSelectTool, handleSelectWorkflow]);

  // Reset checkboxes after send
  const [localDetailLog, setLocalDetailLog] = useState(false);
  const [localDownloadLog, setLocalDownloadLog] = useState(false);

  useEffect(() => {
    setLocalDetailLog(detailLogEnabled);
  }, [detailLogEnabled]);

  useEffect(() => {
    setLocalDownloadLog(downloadLogEnabled);
  }, [downloadLogEnabled]);

  const handleSend = async () => {
    const trimmed = prompt.trim();
    if (!trimmed || !activeChatId || isStreaming) return;

    const activeChat = chats.find((c) => c.id === activeChatId);
    if (!activeChat) return;

    // Agent selection: try to match a specific agent, fall back to default agent
    const agents = resources.filter((r) => r.type === 'agent');
    const defaultAgent = agents.find((a) => a.id === 'default-agent');

    // Simple heuristic: if the prompt mentions keywords related to a specific agent, use it;
    // otherwise use the default agent for general Q&A.
    const selectedAgent = matchAgent(trimmed, agents) || defaultAgent;

    if (!selectedAgent) {
      addMessage(activeChatId, {
        id: uuidv4(),
        role: 'assistant',
        content: '⚠️ No agent configured. Please create an agent in the Studio.',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const sequence = getMessageSequence(activeChatId);

    // Add user message
    const userMsg: ChatMessage = {
      id: uuidv4(),
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };
    addMessage(activeChatId, userMsg);

    // Add placeholder assistant message
    const assistantMsgId = uuidv4();
    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: new Date().toISOString(),
    };
    addMessage(activeChatId, assistantMsg);

    setPrompt('');
    setLocalDetailLog(false);
    setDetailLogEnabled(false);
    setLocalDownloadLog(false);
    setDownloadLogEnabled(false);
    setIsStreaming(true);

    // Create abort controller for this run
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    try {
      // Execute any /tool invocations in the prompt before sending to the agent.
      // This allows users to type e.g. "/jira-fetch NBID-4013" and have the tool
      // actually call the Jira API, with results fed into the LLM context.
      const { augmentedPrompt } = await executeToolsInPrompt(trimmed);

      // Stream chunks: update the assistant message in real-time
      let streamedContent = '';
      const onStreamChunk = (chunk: string) => {
        streamedContent += chunk;
        useChatStore.setState((state) => ({
          chats: state.chats.map((c) => {
            if (c.id !== activeChatId) return c;
            return {
              ...c,
              messages: c.messages.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, content: streamedContent }
                  : m
              ),
              updatedAt: new Date().toISOString(),
            };
          }),
        }));
      };

      // Confirmation callback: when a step needs user confirmation,
      // update the assistant message with confirmData and wait for user action
      const onConfirm = (confirmData: import('../../services/agentService').ConfirmData) => {
        return new Promise<boolean>((resolve) => {
          useChatStore.setState((state) => ({
            chats: state.chats.map((c) => {
              if (c.id !== activeChatId) return c;
              return {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        content: streamedContent,
                        confirmData: {
                          ...confirmData,
                          _resolve: resolve,
                        },
                      }
                    : m
                ),
                updatedAt: new Date().toISOString(),
              };
            }),
          }));
        });
      };

      const result = await runAgent({
        chatId: activeChatId,
        sequence,
        userPrompt: augmentedPrompt,
        detailLog: localDetailLog,
        downloadLog: localDownloadLog,
        agent: selectedAgent as any,
        resources,
        workingDirectory: workingDir,
        modelOverride: overrideModelId || undefined,
        onStreamChunk,
        abortSignal: abortController.signal,
        onConfirm,
      });

      // Final update with trace data
      const updatedMsg: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: result.content,
        timestamp: new Date().toISOString(),
        trace: result.simpleTrace,
        detailTrace: result.detailTrace,
      };

      // Replace the placeholder
      useChatStore.setState((state) => ({
        chats: state.chats.map((c) => {
          if (c.id !== activeChatId) return c;
          return {
            ...c,
            messages: c.messages.map((m) => (m.id === assistantMsgId ? updatedMsg : m)),
            updatedAt: new Date().toISOString(),
          };
        }),
      }));
    } catch (error) {
      // Check if this was a user-initiated abort
      if (error instanceof DOMException && error.name === 'AbortError') {
        const abortMsg: ChatMessage = {
          id: assistantMsgId,
          role: 'assistant',
          content: '⏹️ 已中断当前请求。',
          timestamp: new Date().toISOString(),
        };
        useChatStore.setState((state) => ({
          chats: state.chats.map((c) => {
            if (c.id !== activeChatId) return c;
            return {
              ...c,
              messages: c.messages.map((m) => (m.id === assistantMsgId ? abortMsg : m)),
              updatedAt: new Date().toISOString(),
            };
          }),
        }));
      } else {
        const errorMsg: ChatMessage = {
          id: assistantMsgId,
          role: 'assistant',
          content: `❌ Error: ${error instanceof Error ? error.message : 'Unknown error'}`,
          timestamp: new Date().toISOString(),
        };
        useChatStore.setState((state) => ({
          chats: state.chats.map((c) => {
            if (c.id !== activeChatId) return c;
            return {
              ...c,
              messages: c.messages.map((m) => (m.id === assistantMsgId ? errorMsg : m)),
              updatedAt: new Date().toISOString(),
            };
          }),
        }));
      }
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  /** Cancel the current agent run */
  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Cmd+Enter (macOS) or Ctrl+Enter (Windows/Linux) to send
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSend();
      historyIndexRef.current = -1;
      return;
    }

    // Up-arrow: cycle through previous user prompts in the current chat
    if (e.key === 'ArrowUp') {
      const activeChat = chats.find((c) => c.id === activeChatId);
      if (!activeChat) return;

      const userMessages = activeChat.messages.filter((m) => m.role === 'user');
      if (userMessages.length === 0) return;

      // Only trigger when cursor is at the start of the input (or input is empty)
      const textarea = textAreaRef.current?.resizableTextArea?.textArea;
      if (textarea && textarea.selectionStart !== 0) return;

      e.preventDefault();

      // If we're not currently navigating history, save the current prompt
      if (historyIndexRef.current === -1) {
        historyIndexRef.current = userMessages.length;
      }

      // Move to previous message (wrap around)
      historyIndexRef.current = historyIndexRef.current - 1;
      if (historyIndexRef.current < 0) {
        historyIndexRef.current = userMessages.length - 1;
      }

      const historicMsg = userMessages[historyIndexRef.current];
      setPrompt(historicMsg.content);
    }

    // Down-arrow: cycle forward through history
    if (e.key === 'ArrowDown') {
      const activeChat = chats.find((c) => c.id === activeChatId);
      if (!activeChat) return;

      const userMessages = activeChat.messages.filter((m) => m.role === 'user');
      if (userMessages.length === 0) return;

      const textarea = textAreaRef.current?.resizableTextArea?.textArea;
      if (textarea && textarea.selectionStart !== textarea.value.length) return;

      e.preventDefault();

      if (historyIndexRef.current === -1) return;

      historyIndexRef.current = historyIndexRef.current + 1;
      if (historyIndexRef.current >= userMessages.length) {
        historyIndexRef.current = -1;
        setPrompt('');
        return;
      }

      const historicMsg = userMessages[historyIndexRef.current];
      setPrompt(historicMsg.content);
    }
  };

  const handleClearWorkingDir = () => {
    setDirInput('');
    setWorkingDir('');
    localStorage.removeItem(WORKING_DIR_STORAGE_KEY);
  };

  const handleRemoveHistoryItem = (dir: string) => {
    const newHistory = dirHistory.filter((d) => d !== dir);
    setDirHistory(newHistory);
    localStorage.setItem(WORKING_DIR_HISTORY_KEY, JSON.stringify(newHistory));
    if (workingDir === dir) {
      handleClearWorkingDir();
    }
  };

  const handlePickDirectory = async () => {
    try {
      // Use the File System Access API to let the user pick a directory
      if (!('showDirectoryPicker' in window)) {
        message.warning('Your browser does not support the directory picker. Please type the path manually.');
        return;
      }
      const dirHandle = await (window as any).showDirectoryPicker({ mode: 'read' });
      const dirName = dirHandle.name;
      // Store the directory handle for later use (e.g., reading files)
      // For now, we store the name as the working directory identifier
      // In a real app, you'd store the handle in IndexedDB
      const v = dirName;
      setDirInput(v);
      setWorkingDir(v);
      localStorage.setItem(WORKING_DIR_STORAGE_KEY, v);
      setDirHistory((prev) => {
        const next = [v, ...prev.filter((d) => d !== v)].slice(0, MAX_HISTORY);
        localStorage.setItem(WORKING_DIR_HISTORY_KEY, JSON.stringify(next));
        return next;
      });
      message.success(`Selected directory: ${dirName}`);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('Directory picker error:', err);
        message.error('Failed to open directory picker.');
      }
    }
  };

  // Build select options from history
  const dirOptions = useMemo(() => {
    return dirHistory.map((d) => ({
      value: d,
      label: d,
    }));
  }, [dirHistory]);

  return (
    <div className="chat-input-container">
      <div className="chat-input-wrapper">
        {/* Context Settings — expandable */}
        <div className="chat-settings-toggle" onClick={() => setSettingsOpen(!settingsOpen)}>
          <Space size={4}>
            {settingsOpen ? <DownOutlined style={{ fontSize: 10 }} /> : <RightOutlined style={{ fontSize: 10 }} />}
            <SettingOutlined />
            <span>Context Settings</span>
            {workingDir && (
              <Tooltip title={`Working directory: ${workingDir}`}>
                <Tag icon={<FolderOutlined />} color="blue" style={{ marginLeft: 8 }}>
                  {workingDir.split('/').pop() || workingDir}
                </Tag>
              </Tooltip>
            )}
            {overrideModelId && (
              <Tooltip title={`Model override (highest priority): ${overrideProviderName} / ${overrideModelId}`}>
                <Tag icon={<ThunderboltOutlined />} color="purple">
                  {overrideModelId}
                </Tag>
              </Tooltip>
            )}
          </Space>
        </div>
        {settingsOpen && (
          <div className="chat-settings-body">
            <div className="chat-settings-row">
              <span className="chat-settings-label">
                <FolderOutlined /> Working Directory
              </span>
              <Select
                style={{ flex: 1 }}
                value={workingDir || undefined}
                placeholder="Select from history or type a path..."
                showSearch
                allowClear
                onClear={handleClearWorkingDir}
                onChange={(val) => {
                  const v = val || '';
                  setDirInput(v);
                  setWorkingDir(v);
                  if (v) {
                    localStorage.setItem(WORKING_DIR_STORAGE_KEY, v);
                    setDirHistory((prev) => {
                      const next = [v, ...prev.filter((d) => d !== v)].slice(0, MAX_HISTORY);
                      localStorage.setItem(WORKING_DIR_HISTORY_KEY, JSON.stringify(next));
                      return next;
                    });
                  } else {
                    localStorage.removeItem(WORKING_DIR_STORAGE_KEY);
                  }
                }}
                onSearch={(val) => setDirInput(val)}
                filterOption={(input, option) =>
                  (option?.label as string)?.toLowerCase().includes(input.toLowerCase())
                }
                options={dirOptions}
                notFoundContent={dirInput ? `Press Enter to add "${dirInput}"` : 'No history yet'}
              />
              <Tooltip title="Pick a folder from your computer">
                <Button
                  icon={<FolderOpenOutlined />}
                  onClick={handlePickDirectory}
                >
                  Browse
                </Button>
              </Tooltip>
            </div>
            {dirHistory.length > 0 && (
              <div className="chat-settings-history">
                <span className="chat-settings-history-label">Recent:</span>
                <Space size={[4, 4]} wrap>
                  {dirHistory.slice(0, 5).map((dir) => (
                    <Tag
                      key={dir}
                      color={dir === workingDir ? 'blue' : 'default'}
                      closable
                      onClose={(e) => {
                        e.preventDefault();
                        handleRemoveHistoryItem(dir);
                      }}
                      style={{ cursor: 'pointer', maxWidth: 260 }}
                      onClick={() => {
                        setDirInput(dir);
                        setWorkingDir(dir);
                        localStorage.setItem(WORKING_DIR_STORAGE_KEY, dir);
                      }}
                    >
                      <span style={{ display: 'inline-block', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', verticalAlign: 'middle' }}>
                        {dir.split('/').pop() || dir}
                      </span>
                    </Tag>
                  ))}
                </Space>
              </div>
            )}
            <div className="chat-settings-hint">
              Click "Browse folders" to pick a directory, or select from history. The default agent uses this as its knowledge base. Leave empty for global context.
            </div>

            {/* Model override — provider first, then model. Highest priority: overrides the agent's own model when set. */}
            <div className="chat-settings-row" style={{ marginTop: 12 }}>
              <span className="chat-settings-label">
                <ApiOutlined /> Provider
              </span>
              <Select
                style={{ width: 200 }}
                placeholder="Agent default"
                allowClear
                value={overrideProviderName || undefined}
                onChange={(val) => setModelOverride(val || null, null)}
                options={providersWithModels.map((p) => ({
                  value: p.name,
                  label: p.label || p.name,
                }))}
                notFoundContent="No providers configured"
              />
              <span className="chat-settings-label" style={{ marginLeft: 12 }}>
                Model
              </span>
              <Select
                style={{ flex: 1 }}
                placeholder={selectedProvider ? 'Choose a model' : 'Select a provider first'}
                allowClear
                disabled={!selectedProvider}
                value={overrideModelId || undefined}
                onChange={(val) => setModelOverride(overrideProviderName, val || null)}
                options={modelOptionsForProvider.map((m) => ({
                  value: m.id,
                  label: m.id,
                }))}
                notFoundContent="No verified models for this provider"
              />
              <Tooltip title="Send a minimal test message to verify this model is reachable">
                <Button
                  icon={<ThunderboltOutlined />}
                  onClick={handleTestOverrideModel}
                  disabled={!overrideModelId}
                  loading={testingModel}
                >
                  Test
                </Button>
              </Tooltip>
            </div>
            <div className="chat-settings-hint">
              If set, this model is used for every chat regardless of which agent is selected. Clear the provider to fall back to each agent's own default model.
            </div>
          </div>
        )}
        <Dropdown
          open={slashOpen}
          menu={{ items: slashMenuItems }}
          trigger={[]}
          placement="topLeft"
          overlayStyle={{ minWidth: 360 }}
        >
          <TextArea
            ref={textAreaRef}
            value={prompt}
            onChange={handlePromptChange}
            onKeyDown={handleKeyDown}
            placeholder="Type your prompt... (Type / to invoke a tool, ⌘+Enter to send, Enter for new line)"
            autoSize={{ minRows: 1, maxRows: 6 }}
            disabled={isStreaming}
            className="chat-input-textarea"
          />
        </Dropdown>
        <div className="chat-input-actions">
          <Checkbox
            checked={localDetailLog}
            onChange={(e) => setLocalDetailLog(e.target.checked)}
            disabled={isStreaming}
          >
            Detail Log
          </Checkbox>
          <Checkbox
            checked={localDownloadLog}
            onChange={(e) => setLocalDownloadLog(e.target.checked)}
            disabled={isStreaming}
          >
            Download Log
          </Checkbox>
          {isStreaming ? (
            <Button
              danger
              icon={<StopOutlined />}
              onClick={handleStop}
            >
              中断
            </Button>
          ) : (
            <Button
              type="primary"
              icon={<SendOutlined />}
              onClick={handleSend}
              disabled={!prompt.trim()}
            >
              Send
            </Button>
          )}
        </div>
      </div>

      {/* Workflow form modal — shown when user selects a workflow from slash menu */}
      <Modal
        title={
          <Space>
            <ApartmentOutlined style={{ color: '#52c41a' }} />
            <span>{selectedWorkflow?.name || 'Workflow'}</span>
            {selectedWorkflow && <Tag color="green">{selectedWorkflow.id}</Tag>}
          </Space>
        }
        open={workflowFormOpen}
        onCancel={() => setWorkflowFormOpen(false)}
        onOk={handleWorkflowFormSubmit}
        okText="Run Workflow"
        width={720}
        styles={{
          body: { minHeight: 200, maxHeight: '70vh', overflow: 'auto' },
        }}
        style={{ minWidth: 520, resize: 'both', overflow: 'auto' }}
        destroyOnClose
      >
        <div style={{ marginBottom: 16, color: '#666', fontSize: 13 }}>
          {selectedWorkflow?.description}
        </div>
        <Form form={workflowForm} layout="vertical">
          {workflowFormFields.map((f) => {
            if (f.type === 'file') {
              return (
                <Form.Item
                  key={f.name}
                  name={f.name}
                  label={f.label}
                  rules={f.required ? [{ required: true, message: `Please select a file` }] : []}
                  extra={f.description}
                  getValueFromEvent={(e) => {
                    // Extract the file path from the file input
                    const file = e?.target?.files?.[0];
                    return file ? (file.path || file.name) : undefined;
                  }}
                >
                  <Input
                    type="file"
                    accept={f.accept || '.xlsx,.xls'}
                    placeholder={`Select ${f.label}`}
                  />
                </Form.Item>
              );
            }
            if (f.type === 'select') {
              return (
                <Form.Item
                  key={f.name}
                  name={f.name}
                  label={f.label}
                  rules={f.required ? [{ required: true, message: `${f.label} is required` }] : []}
                  extra={f.description}
                >
                  <Select
                    options={(f.options || []).map((o: string) => ({ value: o, label: o }))}
                    placeholder={`Select ${f.label}`}
                    allowClear={!f.required}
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
                  rules={f.required ? [{ required: true, message: `${f.label} is required` }] : []}
                  extra={f.description}
                >
                  <Input.TextArea rows={3} placeholder={f.label} />
                </Form.Item>
              );
            }
            return (
              <Form.Item
                key={f.name}
                name={f.name}
                label={f.label}
                rules={f.required ? [{ required: true, message: `${f.label} is required` }] : []}
                extra={f.description}
              >
                <Input placeholder={f.label} />
              </Form.Item>
            );
          })}
        </Form>
      </Modal>
    </div>
  );
}
