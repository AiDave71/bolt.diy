/**
 * types.ts — Agent System Type Definitions
 *
 * This is the single source of truth for all agent interfaces.
 * All agent files import from here. Never duplicate these types elsewhere.
 *
 * Architecture rule: Bolt never touches containers directly.
 * ZeroClaw owns container lifecycle. OpenHands owns agent execution.
 */

// ─────────────────────────────────────────────────────────────
// AGENT EVENT CONTRACT
// All agent→UI communication flows through AgentEvent.
// This is the ONLY allowed communication channel.
// ─────────────────────────────────────────────────────────────

export type AgentEventType =
  | 'planning'
  | 'patching'
  | 'testing'
  | 'tool_call'
  | 'tool_result'
  | 'done'
  | 'error';

export type AgentEvent =
  | {
      type: 'planning';
      /** Human-readable status: "Architect is reading your codebase..." */
      message: string;
    }
  | {
      type: 'patching';
      /** File path being edited, relative to project root */
      path: string;
      /** Unified diff string — apply immediately to WebContainer */
      diff: string;
    }
  | {
      type: 'testing';
      /** Human-readable status: "Running: npm test" */
      message: string;
    }
  | {
      type: 'tool_call';
      name: string;
      args: Record<string, unknown>;
    }
  | {
      type: 'tool_result';
      name: string;
      output: string;
    }
  | {
      type: 'done';
      /** One-sentence summary of what was accomplished */
      summary: string;
      /** Full unified diff of all changes — applied cumulatively */
      fullDiff?: string;
    }
  | {
      type: 'error';
      message: string;
      /** If true, bolt should fall back to basic agent mode */
      fallbackToBasic: boolean;
    };

// ─────────────────────────────────────────────────────────────
// MODEL ROLES
// Maps Continue's role tags to our agent roles.
// Continue: subagent → architect, chat → general, autocomplete → coder
// ─────────────────────────────────────────────────────────────

export type AgentRole = 'architect' | 'coder' | 'tester' | 'general';

export interface RoleTaggedModel {
  name: string;
  label: string;
  provider: string;
  maxTokenAllowed: number;
  maxCompletionTokens?: number;
  /** Which agent role this model is best suited for */
  agentRole?: AgentRole;
}

// ─────────────────────────────────────────────────────────────
// PROJECT SNAPSHOT
// Bolt's file system state passed to agents
// ─────────────────────────────────────────────────────────────

export interface ProjectFile {
  path: string;
  content: string;
  isBinary?: boolean;
}

export type ProjectSnapshot = Record<string, ProjectFile>;

// ─────────────────────────────────────────────────────────────
// AGENT RESULT
// Returned from any agent run (single or swarm)
// ─────────────────────────────────────────────────────────────

export interface AgentResult {
  success: boolean;
  /** Unified diff — apply to WebContainer to reflect all changes */
  diff: string;
  /** Plan produced by Architect (if available) */
  planMd?: string;
  /** One-sentence summary for display in bolt chat */
  summary: string;
  /** Duration in milliseconds */
  durationMs: number;
  /** Error message if success=false */
  error?: string;
}

// ─────────────────────────────────────────────────────────────
// RUNTIME MODES
// Single = 1 agent, 1 container
// Swarm = 3 agents (Architect + Coder + Tester), 3 containers
// Swarm is HARD GATED — see capability-gate.ts
// ─────────────────────────────────────────────────────────────

export type RuntimeMode = 'single' | 'swarm';

export type SwarmAgentRole = 'architect' | 'coder' | 'tester';

export interface SwarmConfig {
  agents: SwarmAgentRole[];
  /** Require human approval before applying swarm output — always true in v1 */
  requireApproval: boolean;
}

// ─────────────────────────────────────────────────────────────
// CONTAINER RUNTIME
// Abstracts ZeroClaw vs dockerode fallback
// ─────────────────────────────────────────────────────────────

export type ContainerRuntimeKind = 'zeroclaw' | 'dockerode' | 'none';

export interface ContainerConfig {
  kind: ContainerRuntimeKind;
  /** Docker image to use inside containers */
  image: string;
  /** Memory limit in MB (default: 512) */
  memoryLimitMb: number;
  /** CPU limit as a float (default: 1.0) */
  cpuLimit: number;
  /** Network mode (default: 'bridge') */
  network: 'bridge' | 'none' | 'host';
  /** Auto-remove container after task (default: true) */
  autoRemove: boolean;
}

export const DEFAULT_CONTAINER_CONFIG: ContainerConfig = {
  kind: 'zeroclaw',
  image: 'node:22-alpine',
  memoryLimitMb: 512,
  cpuLimit: 1.0,
  network: 'bridge',
  autoRemove: true,
};

// ─────────────────────────────────────────────────────────────
// ZEROCLAW FALLBACK MATRIX
// Determines which container runtime to use based on spike result
// ─────────────────────────────────────────────────────────────

export type ZeroClawSpikeResult =
  | 'clean'        // ZeroClaw works cleanly → use ZeroClaw
  | 'needs-shim'   // Thin shim required (< 1 day) → write shim, use ZeroClaw
  | 'too-complex'  // Bridge > 1 day work → fall back to dockerode
  | 'pending';     // Spike not yet run

export function resolveContainerRuntime(
  spikeResult: ZeroClawSpikeResult,
): ContainerRuntimeKind {
  switch (spikeResult) {
    case 'clean':
      return 'zeroclaw';
    case 'needs-shim':
      return 'zeroclaw'; // shim bridges it
    case 'too-complex':
      return 'dockerode'; // fallback — do NOT block the project
    case 'pending':
      return 'none'; // spike must run before containers are used
  }
}

// ─────────────────────────────────────────────────────────────
// OPENHANDS INTEGRATION METHOD
// SDK preferred, MCP stdio bridge as fallback
// ─────────────────────────────────────────────────────────────

export type OpenHandsIntegrationMethod = 'sdk' | 'mcp-stdio' | 'pending';

// ─────────────────────────────────────────────────────────────
// MCP CONFIG
// Shared between bolt settings and agent invocation
// ─────────────────────────────────────────────────────────────

export interface MCPServerConfig {
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
}

// ─────────────────────────────────────────────────────────────
// AGENT RUN OPTIONS
// Passed to openhands-wrapper runAgent() / runSwarm()
// ─────────────────────────────────────────────────────────────

export interface AgentRunOptions {
  task: string;
  model: RoleTaggedModel;
  projectSnapshot: ProjectSnapshot;
  mcpServers: MCPServerConfig[];
  mode: RuntimeMode;
  swarmConfig?: SwarmConfig;
  /** Stream AgentEvents to the UI via this callback */
  onEvent: (event: AgentEvent) => void;
}

// ─────────────────────────────────────────────────────────────
// CAPABILITY GATE STATE
// Tracks swarm eligibility — see capability-gate.ts
// ─────────────────────────────────────────────────────────────

export interface CapabilityGateState {
  /** Number of consecutive successful single-agent tasks */
  consecutiveSuccesses: number;
  /** Required before swarm is unlocked (hard gate = 5) */
  requiredSuccesses: number;
  /** Have all streaming requirements been met? */
  streamingProvenStable: boolean;
  /** Has ZeroClaw spike been completed? */
  zeroClawSpikeComplete: boolean;
  /** Computed: is swarm mode allowed? */
  swarmUnlocked: boolean;
}

export const SWARM_UNLOCK_THRESHOLD = 5;
