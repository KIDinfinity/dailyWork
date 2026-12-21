# Agent Platform Architecture Upgrade Requirements

Version: 2.0

This document supersedes the previous design.

The objective is to evolve the current Workflow-only implementation into a complete Agent Platform capable of managing, generating, testing, and executing the following asset types:

- Tool
- Skill
- Workflow
- Agent

The platform follows a code-first, JSON-first, traceable architecture.

---

# Design Goals

## Goal 1

Keep Homepage clean.

Homepage should only contain:

```text
Chat
Conversation Management
LLM Interaction
```

Development, configuration, testing, and platform management functions must NOT appear on the homepage.

---

## Goal 2

All platform management features must be accessible from:

```text
Homepage
    ↓
Settings Icon (⚙️)
    ↓
Studio
```

All Tool, Skill, Workflow, and Agent management features belong inside Studio.

---

## Goal 3

Avoid creating separate pages for every asset.

Bad Design:

```text
Tool Create
Tool Test

Skill Create
Skill Test

Workflow Create
Workflow Test

Agent Create
Agent Test
```

This creates:

```text
8+ pages
Large duplicated code
Poor maintainability
Confusing navigation
```

Preferred Design:

```text
Studio

├── Assets
├── Designer
├── Tester
└── Runtime
```

Centralized and scalable.

---

# Directory Structure

Assets must remain code-first.

```text
agent-platform/

├── packages/

│   ├── tools/
│   ├── skills/
│   ├── workflows/
│   └── agents/

├── runtime/

│   ├── traces/
│   ├── plans/
│   ├── sessions/
│   └── executions/

├── config/

└── logs/
```

---

# Studio Navigation

```text
Studio

├── Assets

│   ├── Tools
│   ├── Skills
│   ├── Workflows
│   └── Agents

├── Designer

│   └── Create Asset

├── Tester

│   ├── Tool Test
│   ├── Skill Test
│   ├── Workflow Test
│   └── Agent Test

└── Runtime
```

---

# Assets Module

Purpose:

Browse and manage existing assets.

---

## Assets Page Layout

```text
+------------------------------------------------+
| Asset Type                                     |
|------------------------------------------------|
| Tools                                          |
| Skills                                         |
| Workflows                                      |
| Agents                                         |
+------------------------------------------------+

Selected Asset List

query-order
send-email
generate-pdf
...
```

---

## Asset Actions

Each asset supports:

```text
View
Edit
Delete
Duplicate
Export
Test
```

---

# Designer Module

Current implementation only supports Workflow generation.

Upgrade requirement:

Designer must support creation of all asset types.

---

# Designer Page

Single page.

Do NOT create four separate creation pages.

---

## Layout

```text
Asset Type

(o) Tool
(o) Skill
(o) Workflow
(o) Agent
```

---

## Prompt Input

Single prompt input.

Example:

```text
Create a workflow that finds an order owner and sends a notification email.
```

or

```text
Create a tool that queries customer profile information.
```

or

```text
Create an agent that handles claim processing.
```

---

## Generate Button

```text
[ Generate ]
```

---

# LLM Generation Requirement

The LLM must generate the selected asset definition.

Output format must be JSON only.

No markdown.

No explanations.

No natural language.

---

# Tool Generation Example

```json
{
  "type": "tool",
  "id": "query-customer",
  "name": "Query Customer",
  "description": "Retrieve customer profile",
  "inputSchema": {},
  "outputSchema": {}
}
```

---

# Skill Generation Example

```json
{
  "type": "skill",
  "id": "find-customer",
  "description": "Find customer details",
  "tools": ["query-customer", "query-policy"]
}
```

---

# Workflow Generation Example

```json
{
  "type": "workflow",
  "id": "notify-owner",
  "steps": [
    {
      "nodeType": "tool",
      "nodeId": "query-order"
    },
    {
      "nodeType": "tool",
      "nodeId": "query-user"
    },
    {
      "nodeType": "tool",
      "nodeId": "send-email"
    }
  ]
}
```

---

# Agent Generation Example

```json
{
  "type": "agent",
  "id": "claim-agent",

  "availableSkills": [],

  "availableWorkflows": [],

  "availableTools": []
}
```

---

# Review Process

All assets must pass through review before saving.

Flow:

```text
Prompt
    ↓

Generate
    ↓

Review
    ↓

Approve
    ↓

Save
```

---

## Review Panel

Display:

### JSON View

Generated asset JSON.

### Visual View

Human-friendly visual representation.

---

# Tool Review

Display:

```text
Tool Name

Input Schema

Output Schema
```

---

# Skill Review

Display:

```text
query-customer
        ↓
query-policy
```

---

# Workflow Review

Display:

```text
query-order
      ↓
query-user
      ↓
send-email
```

---

# Agent Review

Display:

```text
Agent

Available Skills

Available Workflows

Available Tools
```

---

# Save Process

After approval:

Save automatically into corresponding package directory.

---

## Tool

```text
packages/tools/
```

---

## Skill

```text
packages/skills/
```

---

## Workflow

```text
packages/workflows/
```

---

## Agent

```text
packages/agents/
```

---

# Tester Module

The previous implementation focused on Workflow testing.

This is no longer sufficient.

Tester must support all asset types.

---

# Tester Architecture

One page.

Use Tabs.

---

## Tabs

```text
Tool
Skill
Workflow
Agent
```

This allows future expansion while keeping navigation simple.

---

# Tool Test

Tool testing focuses on:

```text
Input

Output

Response

Schema Validation
```

---

## Tool Test UI

```text
Select Tool

query-order
```

Input:

```json
{
  "orderId": "A123"
}
```

Button:

```text
[ Execute ]
```

Output:

```json
{
  "ownerId": "U001"
}
```

---

# Tool Validation

Display:

```text
✅ Success

✅ Response Time

✅ Output Schema

✅ Output Content
```

---

# Skill Test

Skill testing focuses on:

```text
Tool Calling Sequence

Intermediate Results

Final Result
```

---

## Skill Visualization

```text
query-order
      ↓
query-user
```

---

# Skill Validation

Display:

```text
✅ Tool Selection

✅ Tool Order

✅ Intermediate Output

✅ Final Output
```

---

# Workflow Test

Workflow testing focuses on:

```text
Execution Flow

Branch Logic

Condition Logic

Input Mapping

Output Mapping
```

---

## Workflow Visualization

```text
query-order
      ↓
query-user
      ↓
send-email
```

---

# Workflow Validation

Display:

```text
✅ Node Execution Order

✅ Branch Selection

✅ Variable Mapping

✅ Final Result
```

---

# Agent Test

Agent testing differs fundamentally from Tool, Skill, and Workflow testing.

The purpose is NOT execution.

The purpose is planning validation.

---

# Agent Test Flow

```text
Prompt
    ↓

Generate Plan
    ↓

Review Plan
```

---

## Input

```text
Find order A123 owner and send notification email.
```

---

## Generate Plan

```text
[ Generate Plan ]
```

---

# Agent Planning Output

```json
{
  "agentId": "order-agent",

  "workflowId": "notify-owner",

  "plan": [
    {
      "type": "tool",
      "id": "query-order"
    },
    {
      "type": "tool",
      "id": "query-user"
    },
    {
      "type": "tool",
      "id": "send-email"
    }
  ]
}
```

---

# Agent Visualization

```text
Prompt

     ↓

order-agent

     ↓

notify-owner

     ↓

query-order

     ↓

query-user

     ↓

send-email
```

---

# Agent Validation

Display:

```text
✅ Correct Agent Selected

✅ Correct Workflow Selected

✅ Correct Skill Selected

✅ Correct Tool Chain

✅ Plan Matches Expectation
```

---

# Planning Mode Requirement

Agent tests must never execute anything.

Forbidden:

```text
Call APIs

Database Updates

Send Emails

Write Files

Modify Systems

External Integrations
```

Allowed:

```text
Generate Plan

Generate Call Chain

Generate Reasoning

Generate Workflow Selection
```

---

# Runtime Module (Future)

Keep menu entry.

Implementation can be empty for now.

---

# Future Runtime Responsibilities

```text
Execution

Trace

Logs

Replay

Debugging

Monitoring
```

---

# Future Trace Structure

```text
runtime/traces/

YYYY-MM-DD/

run-001/

├── prompt.json
├── plan.json
├── execution.json
├── result.json
└── summary.json
```

---

# Core Platform Principles

## Principle 1

Everything is JSON.

---

## Principle 2

Everything is persisted as files.

---

## Principle 3

All assets are versionable.

---

## Principle 4

All planning is reviewable.

---

## Principle 5

Planning and execution are separated.

---

## Principle 6

Agent is a planner.

Agent is NOT an executor.

---

## Principle 7

Execution should always be traceable.

---

# Final Platform Architecture

```text
Homepage

└── Chat


⚙️ Settings

└── Studio

    ├── Assets

    │   ├── Tools
    │   ├── Skills
    │   ├── Workflows
    │   └── Agents

    ├── Designer

    │   └── Create Asset

    ├── Tester

    │   ├── Tool Tab
    │   ├── Skill Tab
    │   ├── Workflow Tab
    │   └── Agent Tab

    └── Runtime
```

Goal:

Build a maintainable, scalable, LLM-native Agent Platform where all Tool, Skill, Workflow, and Agent assets can be created, reviewed, tested, persisted, and eventually executed with full traceability.
