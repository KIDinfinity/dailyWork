import { List, Typography, Popconfirm, Button } from 'antd';
import { DeleteOutlined, MessageOutlined } from '@ant-design/icons';
import { useChatStore } from '../../store/chatStore';

const { Text } = Typography;

export default function ChatList() {
  const { chats, activeChatId, setActiveChat, deleteChat } = useChatStore();

  if (chats.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '40px 16px', color: '#999' }}>
        <MessageOutlined style={{ fontSize: 32, marginBottom: 8 }} />
        <p>No chats yet. Create one to get started.</p>
      </div>
    );
  }

  return (
    <List
      dataSource={chats}
      renderItem={(chat) => (
        <List.Item
          key={chat.id}
          className={`chat-list-item ${chat.id === activeChatId ? 'active' : ''}`}
          onClick={() => setActiveChat(chat.id)}
          style={{
            cursor: 'pointer',
            padding: '10px 12px',
            borderRadius: 8,
            marginBottom: 4,
            background: chat.id === activeChatId ? 'var(--color-active-item-bg)' : 'transparent',
            border: 'none',
          }}
          actions={[
            <Popconfirm
              key="delete"
              title="Delete this chat?"
              onConfirm={(e) => {
                e?.stopPropagation();
                deleteChat(chat.id);
              }}
              onCancel={(e) => e?.stopPropagation()}
            >
              <Button
                type="text"
                size="small"
                danger
                icon={<DeleteOutlined />}
                onClick={(e) => e.stopPropagation()}
              />
            </Popconfirm>,
          ]}
        >
          <List.Item.Meta
            title={
              <Text ellipsis style={{ fontSize: 14, fontWeight: chat.id === activeChatId ? 600 : 400 }}>
                {chat.title}
              </Text>
            }
            description={
              <Text type="secondary" style={{ fontSize: 12 }}>
                {new Date(chat.updatedAt).toLocaleDateString()}
              </Text>
            }
          />
        </List.Item>
      )}
    />
  );
}
