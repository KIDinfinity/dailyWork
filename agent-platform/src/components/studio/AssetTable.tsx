import { useState, useEffect } from 'react';
import { Table, Button, Tag, Space, Modal, Form, Input, Select, Popconfirm, Typography, Descriptions, message } from 'antd';
import {
  EditOutlined,
  DeleteOutlined,
  EyeOutlined,
  ExperimentOutlined,
  CopyOutlined,
  ExportOutlined,
  ThunderboltOutlined,
  ApartmentOutlined,
  PlayCircleOutlined,
} from '@ant-design/icons';
import { useResourceStore } from '../../store/resourceStore';
import { downloadJSON } from '../../utils/download';
import { getProvidersWithModels, type ProviderWithModels } from '../../services/configService';
import { testModelConnectivity } from '../../services/llmService';
import ResourceGraph from './ResourceGraph';
import AgentRunForm from './AgentRunForm';
import type { Resource, ResourceType } from '../../types';
import './AssetTable.css';

const { TextArea } = Input;
const { Text, Paragraph } = Typography;

interface Props {
  resourceType: ResourceType;
  /** Called when the user clicks "Test" on a row — switches the parent to the Test tab. */
  onTest?: (resource: Resource) => void;
}

const typeColors: Record<ResourceType, string> = {
  tool: 'orange',
  skill: 'cyan',
  workflow: 'purple',
  agent: 'blue',
};

const columns = [
  {
    title: 'Name',
    dataIndex: 'name',
    key: 'name',
    render: (name: string, record: Resource) => (
      <Space>
        <Tag color={typeColors[record.type]}>{record.type.toUpperCase()}</Tag>
        <Text strong>{name}</Text>
      </Space>
    ),
  },
  {
    title: 'Description',
    dataIndex: 'description',
    key: 'description',
    ellipsis: true,
  },
  {
    title: 'Details',
    key: 'details',
    render: (_: unknown, record: Resource) => {
      if (record.type === 'tool') {
        const keys = Object.keys(record.inputSchema || {}).join(', ');
        return <Text type="secondary">Inputs: {keys || 'none'}</Text>;
      }
      if (record.type === 'skill') {
        return <Text type="secondary">Tools: {(record as any).tools?.join(', ') || 'none'}</Text>;
      }
      if (record.type === 'workflow') {
        return <Text type="secondary">Steps: {(record as any).steps?.length || 0}</Text>;
      }
      if (record.type === 'agent') {
        const a = record as any;
        return <Text type="secondary">Skills: {a.availableSkills?.length || 0}, Tools: {a.availableTools?.length || 0}</Text>;
      }
      return null;
    },
  },
];

export default function AssetTable({ resourceType, onTest }: Props) {
  const { addResource, updateResource, deleteResource, getResourcesByType } =
    useResourceStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingResource, setEditingResource] = useState<Resource | null>(null);
  const [viewingResource, setViewingResource] = useState<Resource | null>(null);
  const [graphingResource, setGraphingResource] = useState<Resource | null>(null);
  const [runningResource, setRunningResource] = useState<Resource | null>(null);
  const [providersWithModels, setProvidersWithModels] = useState<ProviderWithModels[]>([]);
  const [testingModel, setTestingModel] = useState(false);
  const [form] = Form.useForm();

  const filteredResources = getResourcesByType(resourceType);

  // Load all available (verified) models, grouped by provider, for the agent edit form
  useEffect(() => {
    if (resourceType === 'agent') {
      getProvidersWithModels().then(setProvidersWithModels).catch(() => setProvidersWithModels([]));
    }
  }, [resourceType]);

  const defaultModelProvider = Form.useWatch('defaultModelProvider', form);
  const watchedDefaultModel = Form.useWatch('defaultModel', form);
  const modelsForDefaultProvider =
    providersWithModels.find((p) => p.name === defaultModelProvider)?.models || [];

  const handleTestModel = async (modelId: string | undefined) => {
    if (!modelId) return;
    setTestingModel(true);
    try {
      const result = await testModelConnectivity(modelId);
      if (result.ok) {
        message.success(`✅ ${modelId} is reachable (${result.durationMs}ms)`);
      } else {
        message.error(`❌ ${modelId} failed: ${result.message}`);
      }
    } finally {
      setTestingModel(false);
    }
  };

  const handleEdit = (resource: Resource) => {
    setEditingResource(resource);
    const values: Record<string, unknown> = { ...resource };
    // Convert arrays to comma-separated strings for form display
    if (resource.type === 'skill') {
      values.tools = (resource as any).tools?.join(', ') || '';
    }
    if (resource.type === 'workflow') {
      values.stepsStr = JSON.stringify((resource as any).steps || [], null, 2);
    }
    if (resource.type === 'agent') {
      values.availableTools = (resource as any).availableTools?.join(', ') || '';
      values.availableSkills = (resource as any).availableSkills?.join(', ') || '';
      values.availableWorkflows = (resource as any).availableWorkflows?.join(', ') || '';
      values.allowedModels = (resource as any).allowedModels || [];
      values.defaultModel = (resource as any).defaultModel || '';
      // Prefill the provider cascade based on which provider owns the current default model
      const owningProvider = providersWithModels.find((p) =>
        p.models.some((m) => m.id === (resource as any).defaultModel)
      );
      values.defaultModelProvider = owningProvider?.name;
    }
    form.setFieldsValue(values);
    setModalOpen(true);
  };

  const handleDelete = (id: string) => {
    deleteResource(id);
  };

  const handleSave = async () => {
    const values = await form.validateFields();
    const processed: Record<string, unknown> = { ...values };

    // Convert comma-separated strings back to arrays
    if (resourceType === 'skill') {
      processed.tools = values.tools
        ? values.tools.split(',').map((s: string) => s.trim()).filter(Boolean)
        : [];
    }
    if (resourceType === 'workflow') {
      try {
        processed.steps = values.stepsStr ? JSON.parse(values.stepsStr) : [];
      } catch {
        processed.steps = [];
      }
      delete processed.stepsStr;
    }
    if (resourceType === 'agent') {
      processed.availableTools = values.availableTools
        ? values.availableTools.split(',').map((s: string) => s.trim()).filter(Boolean)
        : [];
      processed.availableSkills = values.availableSkills
        ? values.availableSkills.split(',').map((s: string) => s.trim()).filter(Boolean)
        : [];
      processed.availableWorkflows = values.availableWorkflows
        ? values.availableWorkflows.split(',').map((s: string) => s.trim()).filter(Boolean)
        : [];
      processed.allowedModels = Array.isArray(values.allowedModels) ? values.allowedModels : [];
      processed.defaultModel = values.defaultModel || undefined;
      delete processed.defaultModelProvider; // UI-only cascade field, not part of the AgentResource schema
    }

    if (editingResource) {
      updateResource(editingResource.id, processed as any);
    }
    setModalOpen(false);
    form.resetFields();
  };

  const handleDuplicate = (record: Resource) => {
    const copy = {
      ...record,
      id: `${record.id}-copy-${Date.now()}`,
      name: `${record.name} (Copy)`,
    } as Resource;
    addResource(copy);
    message.success(`Duplicated as "${copy.name}"`);
  };

  const handleExport = (record: Resource) => {
    downloadJSON(`${record.id}.json`, record);
  };

  const actionColumn = {
    title: 'Actions',
    key: 'actions',
    render: (_: unknown, record: Resource) => (
      <Space wrap>
        <Button
          type="link"
          size="small"
          icon={<EyeOutlined />}
          onClick={() => setViewingResource(record)}
        >
          View
        </Button>
        <Button
          type="link"
          size="small"
          icon={<ApartmentOutlined />}
          onClick={() => setGraphingResource(record)}
        >
          Graph
        </Button>
        {record.type === 'agent' && (record as any).inputFields?.length > 0 && (
          <Button
            type="link"
            size="small"
            icon={<PlayCircleOutlined />}
            onClick={() => setRunningResource(record)}
          >
            Run
          </Button>
        )}
        <Button
          type="link"
          size="small"
          icon={<EditOutlined />}
          onClick={() => handleEdit(record)}
        >
          Edit
        </Button>
        <Button
          type="link"
          size="small"
          icon={<ExperimentOutlined />}
          onClick={() => onTest?.(record)}
        >
          Test
        </Button>
        <Button
          type="link"
          size="small"
          icon={<CopyOutlined />}
          onClick={() => handleDuplicate(record)}
        >
          Duplicate
        </Button>
        <Button
          type="link"
          size="small"
          icon={<ExportOutlined />}
          onClick={() => handleExport(record)}
        >
          Export
        </Button>
        <Popconfirm
          title="Delete this resource?"
          onConfirm={() => handleDelete(record.id)}
        >
          <Button type="link" size="small" danger icon={<DeleteOutlined />}>
            Delete
          </Button>
        </Popconfirm>
      </Space>
    ),
  };

  const renderViewDetails = (record: Resource) => {
    const common = (
      <Descriptions column={1} size="small" bordered>
        <Descriptions.Item label="ID">{record.id}</Descriptions.Item>
        <Descriptions.Item label="Name">{record.name}</Descriptions.Item>
        <Descriptions.Item label="Description">{record.description}</Descriptions.Item>
        {record.type === 'skill' && (
          <Descriptions.Item label="Tools">
            {(record as any).tools?.join(', ') || 'none'}
          </Descriptions.Item>
        )}
        {record.type === 'workflow' && (
          <Descriptions.Item label="Steps">
            {(record as any).steps?.length || 0}
          </Descriptions.Item>
        )}
        {record.type === 'agent' && (
          <>
            <Descriptions.Item label="Available Tools">
              {(record as any).availableTools?.join(', ') || 'none'}
            </Descriptions.Item>
            <Descriptions.Item label="Available Skills">
              {(record as any).availableSkills?.join(', ') || 'none'}
            </Descriptions.Item>
            <Descriptions.Item label="Available Workflows">
              {(record as any).availableWorkflows?.join(', ') || 'none'}
            </Descriptions.Item>
            <Descriptions.Item label="Allowed Models">
              {(record as any).allowedModels?.join(', ') || 'all'}
            </Descriptions.Item>
            <Descriptions.Item label="Default Model">
              {(record as any).defaultModel || 'Auto (first allowed)'}
            </Descriptions.Item>
          </>
        )}
      </Descriptions>
    );

    return (
      <>
        {common}
        <Paragraph style={{ marginTop: 16 }}>
          <Text strong>Raw JSON</Text>
        </Paragraph>
        <pre className="resource-view-json">{JSON.stringify(record, null, 2)}</pre>
      </>
    );
  };

  const renderFormFields = () => {
    return (
      <>
        <Form.Item name="name" label="Name" rules={[{ required: true, message: 'Name is required' }]}>
          <Input placeholder="Resource name" />
        </Form.Item>
        <Form.Item name="description" label="Description">
          <TextArea rows={2} placeholder="Description" />
        </Form.Item>

        {resourceType === 'tool' && (
          <>
            <Form.Item name="inputSchema" label="Input Schema (JSON)">
              <TextArea rows={3} placeholder='{"orderId": "string"}' />
            </Form.Item>
            <Form.Item name="outputSchema" label="Output Schema (JSON)">
              <TextArea rows={3} placeholder='{"status": "string"}' />
            </Form.Item>
          </>
        )}

        {resourceType === 'skill' && (
          <Form.Item name="tools" label="Tool IDs (comma separated)">
            <Input placeholder="query-order, query-user" />
          </Form.Item>
        )}

        {resourceType === 'workflow' && (
          <Form.Item name="stepsStr" label="Steps (JSON array)">
            <TextArea
              rows={6}
              placeholder='[{"id": "step-1", "skillId": "customer-support", "description": "..."}]'
            />
          </Form.Item>
        )}

        {resourceType === 'agent' && (
          <>
            <Form.Item name="availableTools" label="Available Tools (comma separated)">
              <Input placeholder="query-order, query-user, send-email" />
            </Form.Item>
            <Form.Item name="availableSkills" label="Available Skills (comma separated)">
              <Input placeholder="customer-support" />
            </Form.Item>
            <Form.Item name="availableWorkflows" label="Available Workflows (comma separated)">
              <Input placeholder="order-inquiry" />
            </Form.Item>
            <Form.Item
              name="allowedModels"
              label="Allowed Models"
              tooltip="Leave empty to allow all verified models from every provider"
            >
              <Select
                mode="multiple"
                placeholder="All verified models allowed"
                allowClear
                options={providersWithModels.map((p) => ({
                  label: p.label || p.name,
                  title: p.label || p.name,
                  options: p.models.map((m) => ({ value: m.id, label: m.id })),
                }))}
                notFoundContent="No verified models available — run `npm run sync-llm`"
              />
            </Form.Item>
            <Form.Item label="Default Model" tooltip="Pick a provider first, then one of its verified models">
              <Space.Compact block>
                <Form.Item name="defaultModelProvider" noStyle>
                  <Select
                    style={{ width: '40%' }}
                    placeholder="Provider"
                    allowClear
                    options={providersWithModels.map((p) => ({ value: p.name, label: p.label || p.name }))}
                    onChange={() => form.setFieldValue('defaultModel', undefined)}
                  />
                </Form.Item>
                <Form.Item name="defaultModel" noStyle>
                  <Select
                    style={{ width: '45%' }}
                    placeholder={defaultModelProvider ? 'Auto (first allowed)' : 'Select a provider first'}
                    allowClear
                    disabled={!defaultModelProvider}
                    options={modelsForDefaultProvider.map((m) => ({ value: m.id, label: m.id }))}
                    notFoundContent="No verified models for this provider"
                  />
                </Form.Item>
                <Button
                  style={{ width: '15%' }}
                  icon={<ThunderboltOutlined />}
                  disabled={!watchedDefaultModel}
                  loading={testingModel}
                  onClick={() => handleTestModel(watchedDefaultModel)}
                >
                  Test
                </Button>
              </Space.Compact>
            </Form.Item>
          </>
        )}

        <Form.Item name="type" hidden>
          <Input />
        </Form.Item>
      </>
    );
  };

  return (
    <div className="resource-table-container">
      <Table
        dataSource={filteredResources}
        columns={[...columns, actionColumn]}
        rowKey="id"
        pagination={{ pageSize: 10 }}
        size="middle"
      />

      <Modal
        title={`Edit ${resourceType.charAt(0).toUpperCase() + resourceType.slice(1)}`}
        open={modalOpen}
        onOk={handleSave}
        onCancel={() => {
          setModalOpen(false);
          form.resetFields();
        }}
        width={600}
        destroyOnClose
      >
        <Form form={form} layout="vertical">
          {renderFormFields()}
        </Form>
      </Modal>

      <Modal
        title={`View ${resourceType.charAt(0).toUpperCase() + resourceType.slice(1)}`}
        open={!!viewingResource}
        onCancel={() => setViewingResource(null)}
        footer={null}
        width={600}
        destroyOnClose
      >
        {viewingResource && renderViewDetails(viewingResource)}
      </Modal>

      <Modal
        title={graphingResource ? `${graphingResource.name} — Call Graph` : 'Call Graph'}
        open={!!graphingResource}
        onCancel={() => setGraphingResource(null)}
        footer={null}
        width={960}
        destroyOnClose
      >
        {graphingResource && <ResourceGraph rootId={graphingResource.id} />}
      </Modal>

      <Modal
        title={runningResource ? `Run ${runningResource.name}` : 'Run Agent'}
        open={!!runningResource}
        onCancel={() => setRunningResource(null)}
        footer={null}
        width={720}
        destroyOnClose
      >
        {runningResource && runningResource.type === 'agent' && <AgentRunForm agent={runningResource as any} />}
      </Modal>
    </div>
  );
}
