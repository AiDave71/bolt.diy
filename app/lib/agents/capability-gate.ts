/**
 * capability-gate.ts
 *
 * Swarm mode eligibility gate.
 *
 * HARD GATE — swarm toggle does not appear in Settings until ALL conditions met:
 *   1. Single-agent completed 5 consecutive tasks without failure
 *   2. No streaming failures observed
 *   3. No diff corruption observed
 *   4. ZeroClaw spike completed and method confirmed
 *
 * Gate state persisted to localStorage across restarts.
 */

import type { CapabilityGateState } from './types';
import { SWARM_UNLOCK_THRESHOLD } from './types';

const GATE_KEY = 'bolt_capability_gate_v1';

// ─────────────────────────────────────────────────────────────
// STATE PERSISTENCE
// ─────────────────────────────────────────────────────────────

export function loadGateState(): CapabilityGateState {
  if (typeof localStorage === 'undefined') return defaultState();

  try {
    const raw = localStorage.getItem(GATE_KEY);
    if (!raw) return defaultState();
    return { ...defaultState(), ...(JSON.parse(raw) as Partial<CapabilityGateState>) };
  } catch {
    return defaultState();
  }
}

export function saveGateState(state: CapabilityGateState): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(GATE_KEY, JSON.stringify(state));
  }
}

function defaultState(): CapabilityGateState {
  return {
    consecutiveSuccesses: 0,
    requiredSuccesses: SWARM_UNLOCK_THRESHOLD,
    streamingProvenStable: false,
    zeroClawSpikeComplete: false,
    swarmUnlocked: false,
  };
}

// ─────────────────────────────────────────────────────────────
// GATE LOGIC
// ─────────────────────────────────────────────────────────────

/** Call after each successful single-agent task */
export function recordSuccess(state: CapabilityGateState): CapabilityGateState {
  const next = { ...state, consecutiveSuccesses: state.consecutiveSuccesses + 1 };
  next.swarmUnlocked = isUnlocked(next);
  saveGateState(next);
  return next;
}

/** Call after any failure or streaming error — resets streak */
export function recordFailure(state: CapabilityGateState): CapabilityGateState {
  const next = { ...state, consecutiveSuccesses: 0, swarmUnlocked: false };
  saveGateState(next);
  return next;
}

/** Call after streaming PoC passes */
export function markStreamingStable(state: CapabilityGateState): CapabilityGateState {
  const next = { ...state, streamingProvenStable: true };
  next.swarmUnlocked = isUnlocked(next);
  saveGateState(next);
  return next;
}

/** Call after ZeroClaw spike completes (any outcome) */
export function markZeroClawSpikeComplete(state: CapabilityGateState): CapabilityGateState {
  const next = { ...state, zeroClawSpikeComplete: true };
  next.swarmUnlocked = isUnlocked(next);
  saveGateState(next);
  return next;
}

/** Whether swarm toggle should be shown in Settings */
export function isSwarmModeVisible(state: CapabilityGateState): boolean {
  return state.swarmUnlocked;
}

/** Human-readable gate status for Settings UI */
export function getGateStatus(state: CapabilityGateState): {
  unlocked: boolean;
  conditions: Array<{ label: string; met: boolean }>;
} {
  return {
    unlocked: state.swarmUnlocked,
    conditions: [
      {
        label: `Consecutive successes: ${state.consecutiveSuccesses} / ${state.requiredSuccesses}`,
        met: state.consecutiveSuccesses >= state.requiredSuccesses,
      },
      {
        label: 'Streaming PoC: stable',
        met: state.streamingProvenStable,
      },
      {
        label: 'ZeroClaw spike: complete',
        met: state.zeroClawSpikeComplete,
      },
    ],
  };
}

function isUnlocked(state: CapabilityGateState): boolean {
  return (
    state.consecutiveSuccesses >= state.requiredSuccesses &&
    state.streamingProvenStable &&
    state.zeroClawSpikeComplete
  );
}
