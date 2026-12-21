import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Layout, Menu, Button, Typography } from 'antd';
import {
  ArrowLeftOutlined,
  AppstoreOutlined,
  BulbOutlined,
  ExperimentOutlined,
  DatabaseOutlined,
} from '@ant-design/icons';
import AssetsPanel from './studio/AssetsPanel';
import DesignerPanel from './studio/DesignerPanel';
import TesterPanel, { type TesterPreselect } from './studio/TesterPanel';
import RuntimePanel from './studio/RuntimePanel';
import type { Resource } from '../types';
import './StudioPage.css';

const { Sider, Content } = Layout;
const { Title } = Typography;

type StudioModule = 'assets' | 'designer' | 'tester' | 'runtime';

const menuItems = [
  { key: 'assets', icon: <AppstoreOutlined />, label: 'Assets' },
  { key: 'designer', icon: <BulbOutlined />, label: 'Designer' },
  { key: 'tester', icon: <ExperimentOutlined />, label: 'Tester' },
  { key: 'runtime', icon: <DatabaseOutlined />, label: 'Runtime' },
];

/**
 * Studio — the single destination behind the Homepage's settings icon.
 * Centralizes all Tool/Skill/Workflow/Agent management into four modules
 * (Assets, Designer, Tester, Runtime) instead of one page per asset type.
 */
export default function StudioPage() {
  const navigate = useNavigate();
  const [activeModule, setActiveModule] = useState<StudioModule>('assets');
  const [testerPreselect, setTesterPreselect] = useState<TesterPreselect | null>(null);

  const handleTestFromAssets = (resource: Resource) => {
    setTesterPreselect({ type: resource.type, resourceId: resource.id });
    setActiveModule('tester');
  };

  const renderModule = () => {
    switch (activeModule) {
      case 'assets':
        return <AssetsPanel onTest={handleTestFromAssets} />;
      case 'designer':
        return <DesignerPanel />;
      case 'tester':
        return <TesterPanel preselect={testerPreselect} />;
      case 'runtime':
        return <RuntimePanel />;
    }
  };

  return (
    <Layout className="studio-layout">
      <Sider width={220} className="studio-sider" theme="light">
        <div className="studio-sider-header">
          <Button
            type="text"
            icon={<ArrowLeftOutlined />}
            onClick={() => navigate('/')}
          >
            Back
          </Button>
          <Title level={4} style={{ margin: '12px 0 0' }}>
            Studio
          </Title>
        </div>
        <Menu
          mode="inline"
          selectedKeys={[activeModule]}
          items={menuItems}
          onClick={({ key }) => setActiveModule(key as StudioModule)}
          className="studio-menu"
        />
      </Sider>
      <Content className="studio-content">{renderModule()}</Content>
    </Layout>
  );
}
