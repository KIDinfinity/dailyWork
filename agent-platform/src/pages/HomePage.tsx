import { useNavigate } from 'react-router-dom';
import { Layout, Button } from 'antd';
import { SettingOutlined } from '@ant-design/icons';
import ChatList from '../components/chat/ChatList';
import ChatArea from '../components/chat/ChatArea';
import ChatInput from '../components/chat/ChatInput';
import { useChatStore } from '../store/chatStore';
import './HomePage.css';

const { Sider, Content } = Layout;

export default function HomePage() {
  const navigate = useNavigate();
  const { activeChatId, createChat } = useChatStore();

  const handleNewChat = () => {
    createChat();
  };

  return (
    <Layout className="homepage-layout">
      {/* Left sidebar: Chat list */}
      <Sider width={280} className="homepage-sider" theme="light">
        <div className="sider-header">
          <h2 className="sider-title">Agent Platform</h2>
          <Button
            type="text"
            icon={<SettingOutlined />}
            onClick={() => navigate('/studio')}
            title="Open Studio"
          />
        </div>
        <div className="sider-body">
          <ChatList />
        </div>
        <div className="sider-footer">
          <Button type="primary" block onClick={handleNewChat}>
            + New Chat
          </Button>
        </div>
      </Sider>

      {/* Main content: Chat area + Input */}
      <Layout className="homepage-main">
        <Content className="homepage-content">
          {activeChatId ? (
            <>
              <ChatArea />
              <ChatInput />
            </>
          ) : (
            <div className="homepage-empty">
              <div className="empty-content">
                <h1>Agent Platform</h1>
                <p>Create a new chat to get started</p>
                <Button type="primary" size="large" onClick={handleNewChat}>
                  + New Chat
                </Button>
              </div>
            </div>
          )}
        </Content>
      </Layout>
    </Layout>
  );
}
