# Agent Platform Product Requirements Document (PRD)

Version: 1.0

---

# Project Vision

Build a code-first Agent Platform that allows users to design, manage, validate, test, and execute AI Agent ecosystems.

The platform manages four core components:

- Tool
- Skill
- Workflow
- Agent

The platform follows the principles below:

1. Everything is stored as code.
2. Everything is JSON.
3. Everything is versionable.
4. Everything is traceable.
5. AI plans first, humans review second.
6. Execution is separated from planning.
7. Planning must be deterministic and inspectable.

The goal is to enable developers and business users to understand exactly:

- Why an Agent selected a tool
- Why a Skill was chosen
- Why a Workflow was generated
- What execution path will occur
- Whether the plan matches expectations before any execution occurs

---

# Core Architecture Philosophy

## Layer Hierarchy

```text
Tool
  ↓
Skill
  ↓
Workflow
  ↓
Agent
```

---

## Tool

A Tool is the smallest executable unit.

Examples:

```text
Query Database
Send Email
Call SAP API
Generate PDF
OCR Recognition
Web Search
Read File
Write File
```

Tool characteristics:

```text
Atomic
Reusable
Executable
Stateless
```

---

## Skill

A Skill is a reusable business capability.

A Skill contains one or more Tools.

Examples:

```text
Find Customer

Contains:
- Query Customer
- Query Policy
```

```text
Generate Claim Report

Contains:
- Query Claim
- Generate PDF
```

Skill characteristics:

```text
Business-oriented
Reusable
Can contain multiple tools
Can be used by workflows
```

---

## Workflow

A Workflow is a deterministic sequence of steps.

A Workflow may contain:

```text
Tools
Skills
Child Workflows
```

Examples:

```text
Claim Review Workflow
```

```text
Customer Onboarding Workflow
```

Workflow characteristics:

```text
Deterministic
Versioned
Reusable
Visualizable
```

---

## Agent

An Agent is responsible for:

```text
Understanding user intent
Planning
Selecting workflows
Selecting skills
Selecting tools
Generating execution plans
```

Agent characteristics:

```text
LLM-driven
Planning-oriented
Non-deterministic
Decision-making layer
```

Agents should never directly execute business logic.

Agents only generate plans.

Execution must be handled by a separate execution engine.

---

# Directory Structure

All entities must be stored on disk.

```text
agent-platform/
│
├── packages/
│
│   ├── tools/
│   │   ├── query-order.json
│   │   ├── query-user.json
│   │   ├── send-email.json
│   │   └── ...
│
│   ├── skills/
│   │   ├── find-order-owner.json
│   │   ├── customer-search.json
│   │   └── ...
│
│   ├── workflows/
│   │   ├── notify-owner.json
│   │   ├── claim-review.json
│   │   └── ...
│
│   └── agents/
│       ├── order-agent.json
│       ├── claim-agent.json
│       └── ...
│
├── runtime/
│
│   ├── traces/
│   ├── plans/
│   ├── sessions/
│   └── executions/
│
├── config/
│
│   ├── llm.config.json
│   ├── platform.config.json
│   └── runtime.config.json
│
└── logs/
```

---

# Unified JSON Standards

Every entity must conform to a schema.

---

# Tool Schema

```json
{
  "id": "query-order",
  "type": "tool",
  "name": "Query Order",
  "description": "Retrieve order information",
  "inputSchema": {
    "orderId": "string"
  },
  "outputSchema": {
    "ownerId": "string",
    "status": "string"
  }
}
```

---

# Skill Schema

```json
{
  "id": "find-order-owner",
  "type": "skill",
  "name": "Find Order Owner",
  "description": "Find owner information for an order",

  "tools": ["query-order", "query-user"]
}
```

---

# Workflow Schema

```json
{
  "id": "notify-owner",
  "type": "workflow",

  "name": "Notify Owner",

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

# Agent Schema

```json
{
  "id": "order-agent",
  "type": "agent",

  "name": "Order Agent",

  "description": "Responsible for order related tasks",

  "availableTools": ["query-order", "query-user", "send-email"],

  "availableSkills": ["find-order-owner"],

  "availableWorkflows": ["notify-owner"]
}
```

---

# Platform Pages

The platform initially contains two major pages.

---

# Page 1 - Workflow Designer

## Purpose

Convert a natural language requirement into a Workflow definition.

This page is for workflow generation only.

This page does not execute anything.

---

## User Flow

```text
User enters requirement

        ↓

Generate Workflow

        ↓

LLM creates workflow draft

        ↓

Review Workflow

        ↓

Edit Workflow

        ↓

Save Workflow
```

---

## UI Layout

### Prompt Input

```text
Describe the workflow to generate
```

Example:

```text
Find order owner and send notification email.
```

---

### Generate Button

```text
[ Generate Workflow ]
```

---

### Workflow Preview Panel

Display generated workflow in both formats:

#### JSON View

```json
{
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

#### Graph View

```text
query-order
      ↓
query-user
      ↓
send-email
```

---

## Save Workflow

Button:

```text
[ Save Workflow ]
```

---

## Save Target

Workflow is persisted into:

```text
agent-platform/packages/workflows/
```

Example:

```text
agent-platform/packages/workflows/notify-owner.json
```

---

## Workflow Generation Rules

Generated workflow IDs must use:

```text
kebab-case
```

Examples:

```text
notify-owner
claim-review
generate-report
create-customer
```

---

## LLM Workflow Output Rules

The LLM must:

```text
Generate JSON only
```

The LLM must not:

```text
Generate markdown
Generate explanation
Generate prose
Generate commentary
```

The response must be valid JSON.

---

# Page 2 - Plan Tester

## Purpose

Validate Agent Planning Behavior.

This page is used for testing.

This page does NOT execute anything.

This page exists for verifying whether generated plans match expectations.

---

# Main Goal

Input Prompt

↓

Agent Planning

↓

Generate Plan

↓

Human Review

---

# User Flow

```text
User Input Prompt

        ↓

Generate Plan

        ↓

LLM Planning

        ↓

Display Plan

        ↓

Review Result
```

---

## Example

User Prompt:

```text
Find order A123 owner and send a reminder email.
```

---

Button:

```text
[ Generate Plan ]
```

---

# Planning Mode

Important:

Every generated plan is planning-only.

The system must not:

```text
Call APIs

Execute Tools

Execute Skills

Execute Workflows

Send Emails

Write Data

Modify Systems

Call External Services
```

This page only generates plans.

---

# Plan Generation Output Schema

```json
{
  "agentId": "order-agent",

  "reasoning": [
    "Need order information",
    "Need owner information",
    "Need send email"
  ],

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

# Plan Visualization

Display both:

## JSON View

```json
{
  "agentId": "order-agent",
  "plan": []
}
```

---

## Execution Graph View

```text
Prompt

  ↓

order-agent

  ↓

query-order

  ↓

query-user

  ↓

send-email
```

---

# Review Checklist

Reviewer must be able to determine:

### Agent Selection

```text
Was the correct agent selected?
```

---

### Workflow Selection

```text
Was the correct workflow selected?
```

---

### Skill Selection

```text
Were the correct skills selected?
```

---

### Tool Selection

```text
Were the correct tools selected?
```

---

### Tool Order

```text
Was the tool sequence correct?
```

---

### Missing Steps

```text
Did the LLM omit any required step?
```

---

### Extra Steps

```text
Did the LLM introduce unnecessary steps?
```

---

# Planner Design Rules

The LLM acts only as a Planner.

The LLM is not responsible for execution.

Correct architecture:

```text
User Prompt
        ↓
Agent
        ↓
LLM Planner
        ↓
Plan JSON
        ↓
Human Review
        ↓
Execution Engine
```

Incorrect architecture:

```text
User Prompt
        ↓
LLM
        ↓
Tool Execution
```

Tool execution must be separated.

---

# Planning Output Contract

The LLM must always return structured JSON.

Never return natural language.

---

## Success Response

```json
{
  "status": "success",
  "agentId": "order-agent",
  "plan": []
}
```

---

## Ambiguous Request

If intent cannot be determined:

```json
{
  "status": "need_human_review",
  "reason": "multiple possible workflows"
}
```

---

## Invalid Request

```json
{
  "status": "invalid_request",
  "reason": "cannot map request to available capabilities"
}
```

---

# Future Phase

Future implementation will support execution.

Planned architecture:

```text
Prompt
    ↓

Plan

    ↓

Approve

    ↓

Execute

    ↓

Trace

    ↓

Result
```

---

# Execution Trace Design

Every execution must produce a trace.

Directory:

```text
runtime/traces/
```

Example:

```text
runtime/traces/

2026-12-03/

run-001/

├── prompt.json
├── plan.json
├── step-01.json
├── step-02.json
├── step-03.json
├── result.json
└── execution-summary.json
```

---

# Long-Term Vision

The platform should become a complete Agent Operating System capable of:

```text
Managing Tools

Managing Skills

Managing Workflows

Managing Agents

Generating Plans

Testing Planning Logic

Reviewing Plans

Executing Workflows

Recording Traces

Visualizing Execution Graphs

Versioning Agent Assets
```

All platform assets should remain:

```text
Human Readable

JSON Native

Git Friendly

LLM Friendly

Traceable

Auditable

Reusable
```
