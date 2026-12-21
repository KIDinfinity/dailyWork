# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## LLM Provider / Model Configuration

All LLM provider credentials and the list of models are defined in a **single source of truth**:
[`llmConfig.json`](../llmConfig.json) at the repository root (one level above this folder).

Two provider types are supported:

- `openai` — any OpenAI-compatible REST endpoint (`baseUrl` + `apiKey`). Currently `my-provider`.
- `copilot` — GitHub Copilot. Set `token` to a GitHub personal access token with Copilot access;
  the app exchanges it for a short-lived Copilot bearer token at request time. Fill in the
  `github-copilot` provider's `token` field (replacing `REPLACE_WITH_YOUR_GITHUB_PAT`) to enable it.

### Syncing & testing models

The app never calls a model unless it has already passed a minimal connectivity test. Run:

```bash
npm run sync-llm
```

This reads `llmConfig.json`, sends one "ping" chat-completion request per model (and auto-discovers
GitHub Copilot's available models when a token is configured), and only writes **verified** models
into the files the app actually reads at runtime:

- `public/config/model-config.json` — full model catalog used by Studio's model pickers
- the `llm:` section of `public/agent-config.yml` — used by the running app to call models

A full pass/fail report is printed to the console and saved to `runtime/sync-llm-report.json`.
Re-run `npm run sync-llm` any time `llmConfig.json` changes.

You can also re-verify a single already-configured model from the UI: the chat input's
"Context Settings" panel and the Studio Agent editor both have a **Test** button next to the
model picker that sends the same minimal connectivity check.



If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
