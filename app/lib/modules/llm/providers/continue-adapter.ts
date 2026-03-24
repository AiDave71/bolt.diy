/**
 * continue-adapter.ts
 *
 * Bridges Continue's 79-provider format to Bolt's BaseProvider interface.
 *
 * Architecture:
 *   Continue BaseLLM (79 providers)
 *     → ContinueProviderAdapter (this file)
 *       → Bolt BaseProvider
 *         → LLMManager (auto-discovers via registry.ts)
 *
 * NOTE: This adapter defines the shape/contract.
 * Actual Continue provider data is pulled at build time via
 * scripts/sync-continue-providers.ts (to be created in Phase 1).
 *
 * Continue role → AgentRole mapping:
 *   subagent    → architect  (planning, autonomous tasks)
 *   chat        → general    (general purpose)
 *   autocomplete→ coder      (fast code generation)
 *   edit        → coder
 *   apply       → coder
 *   summarize   → general
 *   rerank      → tester
 *   embed       → tester
 */

import type { LanguageModelV1 } from 'ai';
import { BaseProvider } from '../base-provider';
import type { ModelInfo, ProviderConfig } from '../types';
import type { IProviderSetting } from '~/types/model';
import type { AgentRole } from '../../../agents/types';

// ─────────────────────────────────────────────────────────────
// ROLE MAPPING
// ─────────────────────────────────────────────────────────────

export const CONTINUE_ROLE_TO_AGENT_ROLE: Record<string, AgentRole> = {
  subagent:     'architect',
  chat:         'general',
  autocomplete: 'coder',
  edit:         'coder',
  apply:        'coder',
  summarize:    'general',
  rerank:       'tester',
  embed:        'tester',
};

// ─────────────────────────────────────────────────────────────
// RECOMMENDED MODELS PER ROLE
// ─────────────────────────────────────────────────────────────

export const RECOMMENDED_MODELS_BY_ROLE: Record<AgentRole, string[]> = {
  architect: [
    'claude-sonnet-4-5',
    'claude-3-7-sonnet-20250219',
    'o3-mini',
    'gemini-2.0-pro',
  ],
  coder: [
    'grok-3-fast',
    'deepseek-coder-v3',
    'devstral-2505',
    'MiniMax-M2.7-highspeed',
  ],
  tester: [
    'claude-haiku-4-5',
    'gemini-2.0-flash',
    'gpt-4o-mini',
  ],
  general: [
    'claude-sonnet-4-5',
    'gpt-4o',
    'gemini-2.0-pro',
  ],
};

// ─────────────────────────────────────────────────────────────
// EXTENDED MODEL INFO WITH ROLE TAG
// ─────────────────────────────────────────────────────────────

export interface RoleTaggedModelInfo extends ModelInfo {
  /** Which agent role this model is best suited for */
  agentRole?: AgentRole;
}

// ─────────────────────────────────────────────────────────────
// CONTINUE PROVIDER DESCRIPTOR
// Minimal shape needed to create a Bolt BaseProvider from Continue data
// ─────────────────────────────────────────────────────────────

export interface ContinueProviderDescriptor {
  /** Continue's providerName e.g. 'anthropic', 'openai', 'minimax' */
  providerName: string;
  displayName: string;
  defaultBaseUrl?: string;
  apiKeyEnvVar?: string;
  supportsDynamicModels: boolean;
  staticModels: Array<{
    id: string;
    label: string;
    contextLength: number;
    maxCompletionTokens?: number;
    /** Continue role tags e.g. ['chat', 'autocomplete'] */
    recommendedRoles?: string[];
  }>;
}

// ─────────────────────────────────────────────────────────────
// ADAPTER CLASS
// ─────────────────────────────────────────────────────────────

export class ContinueProviderAdapter extends BaseProvider {
  name: string;
  staticModels: RoleTaggedModelInfo[];
  config: ProviderConfig;

  private descriptor: ContinueProviderDescriptor;

  constructor(descriptor: ContinueProviderDescriptor) {
    super();
    this.descriptor = descriptor;
    this.name = descriptor.providerName;
    this.config = {
      baseUrl: descriptor.defaultBaseUrl,
      apiTokenKey: descriptor.apiKeyEnvVar,
    };
    this.staticModels = descriptor.staticModels.map((m) =>
      this._toRoleTaggedModel(m),
    );
  }

  private _toRoleTaggedModel(
    m: ContinueProviderDescriptor['staticModels'][number],
  ): RoleTaggedModelInfo {
    const continueRole = m.recommendedRoles?.[0];
    const agentRole: AgentRole =
      continueRole && continueRole in CONTINUE_ROLE_TO_AGENT_ROLE
        ? CONTINUE_ROLE_TO_AGENT_ROLE[continueRole]
        : 'general';

    return {
      name: m.id,
      label: m.label,
      provider: this.descriptor.providerName,
      maxTokenAllowed: m.contextLength,
      maxCompletionTokens: m.maxCompletionTokens,
      agentRole,
    };
  }

  getModelInstance(_options: {
    model: string;
    serverEnv?: Env;
    apiKeys?: Record<string, string>;
    providerSettings?: Record<string, IProviderSetting>;
  }): LanguageModelV1 {
    // TODO Phase 1: implement per-provider using Vercel AI SDK factories
    // e.g. createAnthropic(), createOpenAI(), createGoogleGenerativeAI()
    throw new Error(
      `ContinueProviderAdapter.getModelInstance not yet implemented for ${this.name}`,
    );
  }

  async getDynamicModels(
    apiKeys?: Record<string, string>,
    _settings?: IProviderSetting,
    _serverEnv?: Record<string, string>,
  ): Promise<ModelInfo[]> {
    if (!this.descriptor.supportsDynamicModels) return [];
    // TODO Phase 1: call provider's /models API using apiKeys
    return [];
  }
}

// ─────────────────────────────────────────────────────────────
// FACTORY + HELPERS
// ─────────────────────────────────────────────────────────────

export function createContinueProvider(
  descriptor: ContinueProviderDescriptor,
): ContinueProviderAdapter {
  return new ContinueProviderAdapter(descriptor);
}

export function getModelsByRole(
  models: RoleTaggedModelInfo[],
  role: AgentRole,
): RoleTaggedModelInfo[] {
  return models.filter((m) => m.agentRole === role);
}

export function getRecommendedModelForRole(
  models: RoleTaggedModelInfo[],
  role: AgentRole,
): RoleTaggedModelInfo | undefined {
  const recommended = RECOMMENDED_MODELS_BY_ROLE[role];
  return (
    models.find((m) => m.agentRole === role && recommended.includes(m.name)) ??
    models.find((m) => m.agentRole === role)
  );
}
