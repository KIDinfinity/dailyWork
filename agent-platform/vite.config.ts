import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import fs from 'fs'
import path from 'path'
import yaml from 'js-yaml'
import { runTool } from './server/tools.mjs'

// Load Jira config from agent-config.yml for the dev proxy
function loadJiraProxyTarget(): string | null {
  try {
    const configPath = path.resolve(__dirname, 'config/agent-config.yml')
    const raw = fs.readFileSync(configPath, 'utf8')
    const config = yaml.load(raw) as any
    const baseUrl = config?.jira?.baseUrl
    if (baseUrl && baseUrl !== 'https://your-domain.atlassian.net') {
      return baseUrl.replace(/\/+$/, '')
    }
  } catch { /* ignore */ }
  return null
}

// Load the emailAgent config section (paths/regions/branchAuthor/baseBranch),
// read fresh on every call so edits to agent-config.yml take effect immediately.
function loadEmailAgentConfig(): any {
  const configPath = path.resolve(__dirname, 'config/agent-config.yml')
  const raw = fs.readFileSync(configPath, 'utf8')
  const config = yaml.load(raw) as any
  if (!config?.emailAgent) {
    throw new Error('Missing `emailAgent` section in config/agent-config.yml')
  }
  return config.emailAgent
}

// Load the full agent config (all sections) for normal-agent tool handlers.
function loadFullAgentConfig(): any {
  const configPath = path.resolve(__dirname, 'config/agent-config.yml')
  const raw = fs.readFileSync(configPath, 'utf8')
  return yaml.load(raw) as any
}

const jiraTarget = loadJiraProxyTarget()

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    // Custom plugin: serve config/agent-config.yml directly (bypasses public/
    // directory and Vite's internal cache). Reads from disk on every request
    // so config changes take effect immediately without a restart.
    {
      name: 'serve-agent-config',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url === '/agent-config.yml') {
            try {
              const configPath = path.resolve(__dirname, 'config/agent-config.yml');
              const content = fs.readFileSync(configPath, 'utf8');
              res.setHeader('Content-Type', 'text/yaml; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
              res.setHeader('Pragma', 'no-cache');
              res.setHeader('Expires', '0');
              res.statusCode = 200;
              res.end(content);
            } catch {
              res.statusCode = 500;
              res.end('Failed to read agent-config.yml');
            }
            return;
          }
          // Strip Atlassian cookies from proxied Jira requests to prevent XSRF failures
          if (req.url?.startsWith('/api/jira') && req.headers.cookie) {
            // Remove atlassian.xsrf.token cookie
            const cookies = req.headers.cookie.split(';').filter((c: string) => {
              return !c.trim().startsWith('atlassian.xsrf.token=');
            });
            if (cookies.length === 0) {
              delete req.headers.cookie;
            } else {
              req.headers.cookie = cookies.join(';');
            }
          }
          next();
        });
      },
    },
    // Custom plugin: executes email_agent tool handlers (git/fs/doc operations
    // that must run in Node, not the browser) via a single generic endpoint.
    // Request body: { toolId: string, input: object } -> { success, data | error }.
    {
      name: 'email-agent-tools',
      configureServer(server) {
        server.middlewares.use('/api/email-agent/tool', (req, res) => {
          if (req.method !== 'POST') {
            res.statusCode = 405;
            res.end('Method Not Allowed');
            return;
          }
          let body = '';
          req.on('data', (chunk) => { body += chunk; });
          req.on('end', async () => {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            try {
              const { toolId, input } = JSON.parse(body || '{}');
              const config = loadEmailAgentConfig();
              const data = await runTool(toolId, input || {}, config);
              res.statusCode = 200;
              res.end(JSON.stringify({ success: true, data }));
            } catch (err: any) {
              res.statusCode = 200;
              res.end(JSON.stringify({ success: false, error: err?.message || String(err) }));
            }
          });
        });
      },
    },
    // Custom plugin: executes normal-agent tool handlers (i18n git/fs/liquibase operations
    // that must run in Node, not the browser) via a single generic endpoint.
    // Request body: { toolId: string, input: object } -> { success, data | error }.
    {
      name: 'normal-agent-tools',
      configureServer(server) {
        server.middlewares.use('/api/normal-agent/tool', (req, res) => {
          if (req.method !== 'POST') {
            res.statusCode = 405;
            res.end('Method Not Allowed');
            return;
          }
          let body = '';
          req.on('data', (chunk) => { body += chunk; });
          req.on('end', async () => {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            try {
              const { toolId, input } = JSON.parse(body || '{}');
              const config = loadFullAgentConfig();
              const data = await runTool(toolId, input || {}, config);
              res.statusCode = 200;
              res.end(JSON.stringify({ success: true, data }));
            } catch (err: any) {
              res.statusCode = 200;
              res.end(JSON.stringify({ success: false, error: err?.message || String(err) }));
            }
          });
        });
      },
    },
  ],
  server: {
    proxy: {
      // Proxy /api/jira/* → Jira REST API (bypasses CORS)
      ...(jiraTarget
        ? {
            '/api/jira': {
              target: jiraTarget,
              changeOrigin: true,
              followRedirects: false,
              rewrite: (p) => p.replace(/^\/api\/jira/, ''),
              configure: (proxy: any, _opts: any) => {
                proxy.on('proxyReq', (proxyReq: any, _req: any) => {
                  // Strip browser-specific headers that trigger Jira's XSRF check.
                  // Jira treats requests with Electron/Chromium User-Agent as browser
                  // requests and requires XSRF tokens. Removing these headers makes
                  // Jira treat the request as an API call (Basic Auth bypasses XSRF).
                  proxyReq.removeHeader('cookie');
                  proxyReq.removeHeader('origin');
                  proxyReq.removeHeader('referer');
                  proxyReq.removeHeader('user-agent');
                });
              },
            },
            // Proxy /api/jira-media/* → Atlassian media CDN (for attachment images)
            '/api/jira-media': {
              target: 'https://api.media.atlassian.com',
              changeOrigin: true,
              followRedirects: false,
              rewrite: (p) => p.replace(/^\/api\/jira-media/, ''),
            },
          }
        : {}),
    },
  },
})
