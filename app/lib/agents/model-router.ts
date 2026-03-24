/**
 * model-router.ts
 *
 * Routes a user task to the correct agent model role based on keyword detection.
 * Bridges Continue's role system and OpenHands microagents.
 *
 * Rule: Simple keyword regex only. No ML, no embeddings, no complexity.
 * Ambiguous task → default to 'general'.
 */

import type { AgentRole } from './types';
import type { RoleTaggedModelInfo } from '../modules/llm/providers/continue-adapter';
import {
  getRecommendedModelForRole,
  getModelsByRole,
} from '../modules/llm/providers/continue-adapter';

// ─────────────────────────────────────────────────────────────
// ROUTING RULES — first match wins
// ─────────────────────────────────────────────────────────────

interface RoutingRule {
  role: AgentRole;
  pattern: RegExp;
  label: string;
}

const ROUTING_RULES: RoutingRule[] = [
  {
    role: 'architect',
    pattern: /\b(design|plan|architect|structure|refactor|reorgani[sz]e|migrate|blueprint|scaffold)\b/,
    label: '🧠 Architecture task',
  },
  {
    role: 'coder',
    pattern: /\b(build|add|create|implement|write|code|generate|make|develop|feature|endpoint|component|function|class|module)\b/,
    label: '✏️ Implementation task',
  },
  {
    role: 'tester',
    pattern: /\b(test|fix|debug|verify|check|validate|assert|spec|error|bug|fail|issue|broken)\b/,
    label: '🧪 Testing / debugging task',
  },
];

// ─────────────────────────────────────────────────────────────
// ROUTER
// ─────────────────────────────────────────────────────────────

export interface RoutingDecision {
  role: AgentRole;
  model: RoleTaggedModelInfo;
  label: string;
  matchedPattern?: string;
}

/**
 * Routes a task string to the best available model.
 *
 * @param task - The user's task string from Bolt chat
 * @param availableModels - All role-tagged models from the Continue registry
 * @param defaultModel - Fallback if no role-specific model is available
 */
export function routeModel(
  task: string,
  availableModels: RoleTaggedModelInfo[],
  defaultModel: RoleTaggedModelInfo,
): RoutingDecision {
  const lower = task.toLowerCase();

  for (const rule of ROUTING_RULES) {
    if (rule.pattern.test(lower)) {
      const model =
        getRecommendedModelForRole(availableModels, rule.role) ??
        getModelsByRole(availableModels, rule.role)[0] ??
        defaultModel;

      return {
        role: rule.role,
        model,
        label: rule.label,
        matchedPattern: rule.pattern.source,
      };
    }
  }

  return {
    role: 'general',
    model:
      getRecommendedModelForRole(availableModels, 'general') ?? defaultModel,
    label: '💬 General task',
  };
}

/** Get display label shown in Bolt UI before agent starts */
export function getRoutingLabel(decision: RoutingDecision): string {
  return `${decision.label} → ${decision.model.label}`;
}
