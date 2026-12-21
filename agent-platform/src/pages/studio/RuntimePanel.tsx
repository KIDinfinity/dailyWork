import { Empty, Typography } from 'antd';
import { DatabaseOutlined } from '@ant-design/icons';
import { theme } from '../../theme';

const { Title, Text } = Typography;

/**
 * Runtime module — execution, traces, logs, replay, monitoring.
 * Kept as a menu entry per the platform roadmap; implementation is
 * intentionally empty until an execution engine exists.
 */
export default function RuntimePanel() {
  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: 24 }}>
      <Title level={4}>
        <DatabaseOutlined style={{ color: theme.primary, marginRight: 8 }} />
        Runtime
      </Title>
      <Text type="secondary">
        Execution, traces, logs, replay and monitoring will live here once an execution engine is introduced.
      </Text>
      <div style={{ padding: '64px 0' }}>
        <Empty description="Coming soon" />
      </div>
    </div>
  );
}
