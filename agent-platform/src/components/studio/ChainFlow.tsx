import { Typography } from 'antd';
import './ChainFlow.css';

const { Text } = Typography;

export interface ChainFlowNode {
  key: string;
  label: string;
  sublabel?: string;
  color?: string;
}

interface Props {
  nodes: ChainFlowNode[];
  emptyText?: string;
}

/**
 * Renders a simple vertical "A -> B -> C" chain of nodes.
 * Used across Designer (visual review) and Tester (execution flow) panels
 * for Skill / Workflow / Agent visualizations.
 */
export default function ChainFlow({ nodes, emptyText = 'No nodes' }: Props) {
  if (nodes.length === 0) {
    return <Text type="secondary">{emptyText}</Text>;
  }

  return (
    <div className="chain-flow">
      {nodes.map((node, index) => (
        <div key={node.key} className="chain-flow-item">
          <div
            className="chain-flow-node"
            style={{ borderColor: node.color || '#9b7ec4' }}
          >
            <Text strong>{node.label}</Text>
            {node.sublabel && (
              <Text type="secondary" className="chain-flow-sublabel">
                {node.sublabel}
              </Text>
            )}
          </div>
          {index < nodes.length - 1 && <div className="chain-flow-arrow">↓</div>}
        </div>
      ))}
    </div>
  );
}
