/**
 * openhands-wrapper.ts
 *
 * Bolt's single interface to OpenHands. ALL agent execution goes through here.
 *
 * Architecture rules:
 *   1. OpenHands owns all agent execution — no competing loops
 *   2. Bolt only calls this file — never OpenHands internals directly
 *   3. ZeroClaw is configured here but owned by zeroclaw-runtime.ts
 *   4. Integration method: SDK preferred, MCP stdio fallback
 *   5. Swarm mode only called after capability-gate.ts confirms unlock
 *
 * Integration method detected at startup:
 *   - OPENHANDS_METHOD=sdk  → use @openhands/sdk
 *   - OPENHANDS_METHOD=mcp-stdio → use MCP stdio bridge
 *   - default → auto-detect (try SDK, fallback to MCP)
 */

import type {
  AgentEvent,
  AgentResult,
  AgentRunOptions,
  OpenHandsIntegrationMethod,
  MCPServerConfig,
  SwarmAgentRole,
} from './types';

// ─────────────────────────────────────────────────────────────
// INTEGRATION METHOD DETECTION
// ─────────────────────────────────────────────────────────────

let _integrationMethod: OpenHandsIntegrationMethod = 'pending';

export async function detectIntegrationMethod(): Promise<OpenHandsIntegrationMethod> {
  if (_integrationMethod !== 'pending') return _integrationMethod;

  const envMethod = process.env.OPENHANDS_METHOD as OpenHandsIntegrationMethod | undefined;
  if (envMethod === 'sdk' || envMethod === 'mcp-stdio') {
    _integrationMethod = envMethod;
    return _integrationMethod;
  }

  // Auto-detect: try SDK import
  try {
    // TODO: await import('@openhands/sdk') and verify version stability
    throw new Error('SDK auto-detect not yet implemented');
  } catch {
    _integrationMethod = 'mcp-stdio';
    return 'mcp-stdio';
  }
}

export function getIntegrationMethod(): OpenHandsIntegrationMethod {
  return _integrationMethod;
}

// ─────────────────────────────────────────────────────────────
// MAIN ENTRY POINTS
// ─────────────────────────────────────────────────────────────

/**
 * Run a single OpenHands agent.
 * Default mode — always proven before swarm.
 *
 * Flow:
 *   1. Detect integration method
 *   2. Build config (model + MCP servers + container runtime)
 *   3. Agent emits AgentEvents via onEvent callback
 *   4. Bolt applies 'patching' events to WebContainer in real time
 *   5. On 'done' → return AgentResult with full diff
 */
export async function runAgent(options: AgentRunOptions): Promise<AgentResult> {
  const start = Date.now();
  const method = await detectIntegrationMethod();

  try {
    if (method === 'sdk') {
      return await _runAgentViaSDK(options);
    }
    return await _runAgentViaMCPBridge(options);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    options.onEvent({ type: 'error', message: `Agent failed: ${message}`, fallbackToBasic: true });
    return {
      success: false,
      diff: '',
      summary: `Task failed: ${message}`,
      durationMs: Date.now() - start,
      error: message,
    };
  }
}

/**
 * Run a swarm of 3 specialist agents: Architect → Coder → Tester.
 * Each agent runs in its own ZeroClaw container.
 *
 * ⚠️ HARD GATED: Only call after capability-gate.ts confirms swarmUnlocked.
 *    Never call this directly from bolt's chat handler.
 */
export async function runSwarm(options: AgentRunOptions): Promise<AgentResult> {
  const start = Date.now();

  // Phase 1: Architect
  options.onEvent({ type: 'planning', message: '🧠 Architect is planning...' });
  const architectResult = await _runSwarmAgent('architect', options);
  if (!architectResult.success) {
    return { ...architectResult, durationMs: Date.now() - start };
  }

  // Phase 2: Coder
  options.onEvent({ type: 'patching', path: 'PLAN.md', diff: architectResult.planMd ?? '' });
  const coderResult = await _runSwarmAgent('coder', {
    ...options,
    task: `Implement the plan in PLAN.md:\n\n${architectResult.planMd}`,
  });
  if (!coderResult.success) {
    return { ...coderResult, durationMs: Date.now() - start };
  }

  // Phase 3: Tester
  options.onEvent({ type: 'testing', message: '🧪 Tester is validating...' });
  const testerResult = await _runSwarmAgent('tester', {
    ...options,
    task: `Validate these changes:\n\n${coderResult.diff}`,
  });

  return {
    success: testerResult.success,
    diff: coderResult.diff,
    planMd: architectResult.planMd,
    summary: testerResult.summary,
    durationMs: Date.now() - start,
  };
}

// ─────────────────────────────────────────────────────────────
// PRIVATE IMPLEMENTATIONS
// ─────────────────────────────────────────────────────────────

async function _runAgentViaSDK(_options: AgentRunOptions): Promise<AgentResult> {
  // TODO Phase 2b:
  // const { OpenHandsAgent } = await import('@openhands/sdk');
  // const agent = new OpenHandsAgent({
  //   model: _options.model,
  //   runtime: await getContainerRuntime(),
  //   mcpServers: buildSharedMCPConfig(_options.mcpServers),
  // });
  // for await (const event of agent.run(_options.task, _options.projectSnapshot)) {
  //   _options.onEvent(translateOpenHandsEvent(event));
  // }
  // return agent.getResult();
  throw new Error('SDK integration not yet implemented');
}

async function _runAgentViaMCPBridge(_options: AgentRunOptions): Promise<AgentResult> {
  // TODO Phase 2b:
  // 1. Start OpenHands as MCP server:
  //    command: 'python -m openhands.mcp_server'
  //    args: ['--model', model.name, '--workspace', tempDir]
  // 2. Connect via bolt's existing MCP client infrastructure
  // 3. Call: run_agent({ task, snapshot, mcpServers })
  // 4. Subscribe to event stream → translate to AgentEvents
  // 5. Return result
  throw new Error('MCP stdio bridge not yet implemented');
}

async function _runSwarmAgent(
  _role: SwarmAgentRole,
  _options: AgentRunOptions,
): Promise<AgentResult> {
  // TODO Phase 3:
  // Same as runAgent but with role-specific system prompt
  // and its own isolated ZeroClaw container
  throw new Error(`Swarm agent (${_role}) not yet implemented`);
}

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

/** Shared MCP config — Bolt settings are the source of truth */
export function buildSharedMCPConfig(
  boltMcpServers: MCPServerConfig[],
): MCPServerConfig[] {
  const hasMem0 = boltMcpServers.some((s) => s.name === 'mem0');
  if (!hasMem0) {
    return [MEM0_MCP_DEFAULT, ...boltMcpServers];
  }
  return boltMcpServers;
}

const MEM0_MCP_DEFAULT: MCPServerConfig = {
  name: 'mem0',
  command: 'node',
  args: ['./node_modules/mcp-mem0/dist/index.js'],
  env: { MEM0_API_URL: 'http://localhost:8000' },
};
