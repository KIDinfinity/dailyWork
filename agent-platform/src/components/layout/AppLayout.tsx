import { Outlet } from 'react-router-dom';
import { Layout, Button, Tooltip } from 'antd';
import { SunOutlined, MoonOutlined } from '@ant-design/icons';
import { useThemeStore } from '../../store/themeStore';
import './AppLayout.css';

const { Content } = Layout;

export default function AppLayout() {
  const { mode, toggleMode } = useThemeStore();

  return (
    <Layout className="app-layout">
      <Content className="app-content">
        <Outlet />
      </Content>
      {/* Floating theme toggle */}
      <Tooltip title={mode === 'dark' ? 'Switch to Light' : 'Switch to Dark'}>
        <Button
          className="theme-toggle"
          shape="circle"
          icon={mode === 'dark' ? <SunOutlined /> : <MoonOutlined />}
          onClick={toggleMode}
        />
      </Tooltip>
    </Layout>
  );
}
