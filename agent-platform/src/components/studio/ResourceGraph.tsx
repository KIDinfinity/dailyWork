import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Tooltip, Typography, Empty } from 'antd';
import { useResourceStore } from '../../store/resourceStore';
import { buildResourceGraph, LAYER_ORDER } from '../../utils/resourceGraph';
import type { ResourceType } from '../../types';
import './ResourceGraph.css';

const { Text } = Typography;

const LAYER_LABEL: Record<ResourceType, string> = {
  agent: 'Agent',
  workflow: 'Workflow',
  skill: 'Skill',
  tool: 'Tool',
};

interface Props {
  /** id of the resource to render as the top-most node; its full downstream call tree is shown below it. */
  rootId: string;
}

/**
 * Renders the full tool/skill/workflow/agent call graph for a resource,
 * computed deterministically from the already-loaded resource JSON
 * (see utils/resourceGraph.ts) — no LLM call involved, so it's always
 * in sync and cheap to open from the Assets table.
 */
export default function ResourceGraph({ rootId }: Props) {
  const { resources } = useResourceStore();
  const { nodes, edges } = buildResourceGraph(resources, rootId);

  const stageRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const nodeRefs = useRef(new Map<string, HTMLDivElement>());
  const [, forceRedraw] = useState(0);

  const layersPresent = LAYER_ORDER.filter((layer) => nodes.some((n) => n.type === layer));

  useLayoutEffect(() => {
    const draw = () => {
      const stage = stageRef.current;
      const svg = svgRef.current;
      if (!stage || !svg) return;
      const stageRect = stage.getBoundingClientRect();
      svg.setAttribute('width', String(stage.scrollWidth));
      svg.setAttribute('height', String(stage.scrollHeight));
      svg.innerHTML = '';
      for (const [fromId, toId] of edges) {
        const fromEl = nodeRefs.current.get(fromId);
        const toEl = nodeRefs.current.get(toId);
        if (!fromEl || !toEl) continue;
        const a = fromEl.getBoundingClientRect();
        const b = toEl.getBoundingClientRect();
        const x1 = a.left - stageRect.left + a.width / 2 + stage.scrollLeft;
        const y1 = a.bottom - stageRect.top + stage.scrollTop;
        const x2 = b.left - stageRect.left + b.width / 2 + stage.scrollLeft;
        const y2 = b.top - stageRect.top + stage.scrollTop;
        const midY = (y1 + y2) / 2;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`);
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', 'var(--color-border)');
        path.setAttribute('stroke-width', '1.4');
        svg.appendChild(path);
      }
    };
    const raf = requestAnimationFrame(draw);
    window.addEventListener('resize', draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', draw);
    };
  }, [nodes, edges]);

  // Re-measure once fonts/layout settle (e.g. right after the containing Modal opens).
  useEffect(() => {
    const t = setTimeout(() => forceRedraw((n) => n + 1), 60);
    return () => clearTimeout(t);
  }, [rootId]);

  if (nodes.length === 0) {
    return <Empty description="Resource not found" />;
  }

  return (
    <div className="resource-graph">
      <div className="resource-graph-legend">
        {LAYER_ORDER.map((layer) => (
          <span key={layer} className="resource-graph-legend-item">
            <i className={`resource-graph-dot resource-graph-dot-${layer}`} />
            {LAYER_LABEL[layer]}
          </span>
        ))}
        <span className="resource-graph-legend-item">
          <i className="resource-graph-dot resource-graph-dot-missing" />
          未实现 / 待开发
        </span>
      </div>
      <div className="resource-graph-stage" ref={stageRef}>
        <svg className="resource-graph-edges" ref={svgRef} />
        {layersPresent.map((layer) => (
          <div className="resource-graph-row" key={layer}>
            <span className="resource-graph-row-label">{LAYER_LABEL[layer]}</span>
            {nodes
              .filter((n) => n.type === layer)
              .map((n) => (
                <Tooltip
                  key={n.id}
                  title={
                    <>
                      <div className="resource-graph-tooltip-title">
                        [{n.type}] {n.label} {n.missing && <em>(未实现)</em>}
                      </div>
                      <div>{n.description}</div>
                    </>
                  }
                  placement="top"
                >
                  <div
                    ref={(el) => {
                      if (el) nodeRefs.current.set(n.id, el);
                      else nodeRefs.current.delete(n.id);
                    }}
                    className={`resource-graph-node resource-graph-node-${n.type} ${
                      n.missing ? 'resource-graph-node-missing' : ''
                    } ${n.id === rootId ? 'resource-graph-node-root' : ''}`}
                  >
                    <Text strong>{n.label}</Text>
                  </div>
                </Tooltip>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}
