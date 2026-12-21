// One-off generator for the email_agent tool/skill/workflow/agent graph HTML.
// Reads real resource JSON from packages/{tools,skills,workflows}; the 5
// not-yet-implemented attachment tools are hardcoded from email_agent_design.md
// since they have no JSON file yet. Run with: node generate-graph.mjs
import fs from 'fs';
import path from 'path';

const ROOT = '/Users/226838/Documents/company/project_agent/dailyWork/agent-platform';

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

const toolFiles = [
  'path-resolver', 'fs-read-file', 'fs-write-file', 'fs-copy-template', 'fs-list-dir',
  'word-parse', 'html-diff-compare', 'git-sync-branch', 'git-diff-status', 'git-commit', 'git-push-branch',
];
const tools = {};
for (const id of toolFiles) {
  const j = readJson(path.join(ROOT, 'packages/tools', `${id}.json`));
  tools[id] = { id, name: j.name, desc: j.description, status: 'done' };
}

// Pending tools (design-only, no JSON yet) — descriptions from email_agent_design.md §3
const pendingTools = {
  'attachment-structure-split': {
    id: 'attachment-structure-split', name: 'Attachment Structure Split',
    desc: "把 attachment 目录下的 React 组件树拆分为 header/footer/content 分块及各自版本号。需要专用启发式规则，后续持续调试提升准确度。",
    status: 'pending',
  },
  'template-base-map-read': {
    id: 'template-base-map-read', name: 'Template Base Map Read',
    desc: '读取 templateBasePath (template_base.js) 中 templateCode → baseTemplate 的映射配置。',
    status: 'pending',
  },
  'template-base-map-write': {
    id: 'template-base-map-write', name: 'Template Base Map Write',
    desc: '写入/新增 templateCode 的 base 映射到 template_base.js。',
    status: 'pending',
  },
  'component-version-resolver': {
    id: 'component-version-resolver', name: 'Component Version Resolver',
    desc: '根据内容相似度判断 content 分块应复用现有版本还是新建 V{n}（如 CompanyInformation/V4 → V6）。',
    status: 'pending',
  },
  'jsx-import-updater': {
    id: 'jsx-import-updater', name: 'JSX Import Updater',
    desc: '更新 App.jsx，把指定分块的 import 指向新版本号。',
    status: 'pending',
  },
  'template-render-scaffold': {
    id: 'template-render-scaffold', name: 'Template Render Scaffold',
    desc: '全新 base template 场景下，在 templateRenderPath 下新建 render{REGION}AttachmentV{n}。',
    status: 'pending',
  },
};
Object.assign(tools, pendingTools);

const skillFiles = ['repo-sync', 'requirement-intake', 'email-template-dev', 'attachment-template-dev', 'template-review', 'branch-submit'];
const skills = {};
for (const id of skillFiles) {
  const j = readJson(path.join(ROOT, 'packages/skills', `${id}.json`));
  skills[id] = { id, name: j.name, desc: j.description, tools: j.tools };
}

const workflowFiles = ['email-workflow', 'attachment-workflow'];
const workflows = {};
for (const id of workflowFiles) {
  const j = readJson(path.join(ROOT, 'packages/workflows', `${id}.json`));
  workflows[id] = {
    id, name: j.name, desc: j.description,
    skills: [...new Set(j.steps.map((s) => s.skillId))],
  };
}

const agentJson = readJson(path.join(ROOT, 'packages/agents', 'email-agent.json'));
const agent = {
  id: agentJson.id,
  name: agentJson.name,
  desc: agentJson.description,
  status: 'done',
  workflows: agentJson.availableWorkflows,
};

// ---- Build nodes & edges ----
const nodes = [];
const edges = [];

nodes.push({ id: agent.id, layer: 'agent', label: agent.name, desc: agent.desc, status: agent.status });
for (const wf of Object.values(workflows)) {
  nodes.push({ id: wf.id, layer: 'workflow', label: wf.name, desc: wf.desc, status: 'done' });
  edges.push([agent.id, wf.id]);
}
for (const sk of Object.values(skills)) {
  const used = Object.values(workflows).some((wf) => wf.skills.includes(sk.id));
  nodes.push({ id: sk.id, layer: 'skill', label: sk.name, desc: sk.desc, status: used ? 'done' : 'pending' });
}
for (const wf of Object.values(workflows)) {
  for (const skId of wf.skills) edges.push([wf.id, skId]);
}
for (const t of Object.values(tools)) {
  nodes.push({ id: t.id, layer: 'tool', label: t.name, desc: t.desc, status: t.status });
}
for (const sk of Object.values(skills)) {
  for (const toolId of sk.tools) edges.push([sk.id, toolId]);
}
// fs-list-dir isn't wired into any skill yet — keep it visible as a floating utility tool.

const graphData = JSON.stringify({ nodes, edges });
const htmlPath = path.join(import.meta.dirname, 'email_agent_graph.html');
let html = fs.readFileSync(htmlPath, 'utf8');
html = html.replace(/const GRAPH = .*?;\n/s, `const GRAPH = ${graphData};\n`);
fs.writeFileSync(htmlPath, html);
console.log(`nodes: ${nodes.length}, edges: ${edges.length} — email_agent_graph.html updated in place.`);
