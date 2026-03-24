/**
 * zeroclaw-runtime.ts
 *
 * Container runtime abstraction layer.
 *
 * Architecture rule: ZeroClaw owns container lifecycle.
 * Bolt never touches containers directly.
 * OpenHands calls this via the runtime adapter interface.
 *
 * Fallback matrix:
 *   'clean'       → ZeroClawRuntime (Rust subprocess)
 *   'needs-shim'  → ZeroClawRuntime (via thin Node shim)
 *   'too-complex' → DockerodeRuntime (pure Node, no Rust required)
 *   'pending'     → throws (run spike first)
 *
 * SPIKE required on Day 1 of Phase 3. See MASTER_PLAN.md §5.2
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ContainerConfig, ZeroClawSpikeResult } from './types';
import { DEFAULT_CONTAINER_CONFIG, resolveContainerRuntime } from './types';

const execFileAsync = promisify(execFile);

// ─────────────────────────────────────────────────────────────
// INTERFACE
// ─────────────────────────────────────────────────────────────

export interface ContainerRunResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
}

export interface IContainerRuntime {
  run(
    command: string,
    workspaceMount: string,
    config?: Partial<ContainerConfig>,
  ): Promise<ContainerRunResult>;
  isAvailable(): Promise<boolean>;
  readonly name: string;
}

// ─────────────────────────────────────────────────────────────
// ZEROCLAW RUNTIME
// Calls ZeroClaw Rust binary as Node child_process
//
// SPIKE NOTE: Exact CLI invocation TBD.
// ZeroClaw may support:
//   (a) zeroclaw run --image node:22 --memory 512m -- <command>
//   (b) REST gateway: POST http://localhost:PORT/run
//   (c) Requires custom Node shim
// Spike determines which. See runZeroClawSpike() below.
// ─────────────────────────────────────────────────────────────

export class ZeroClawRuntime implements IContainerRuntime {
  readonly name = 'zeroclaw';
  private binaryPath: string;

  constructor(binaryPath?: string) {
    this.binaryPath = binaryPath ?? process.env.ZEROCLAW_BIN ?? 'zeroclaw';
  }

  async isAvailable(): Promise<boolean> {
    try {
      await execFileAsync(this.binaryPath, ['--version']);
      return true;
    } catch {
      return false;
    }
  }

  async run(
    command: string,
    workspaceMount: string,
    config?: Partial<ContainerConfig>,
  ): Promise<ContainerRunResult> {
    const cfg = { ...DEFAULT_CONTAINER_CONFIG, ...config };
    const start = Date.now();

    // TODO (spike): Confirm exact ZeroClaw CLI args
    const args = [
      'run',
      '--image', cfg.image,
      '--memory', `${cfg.memoryLimitMb}m`,
      '--cpus', String(cfg.cpuLimit),
      '--network', cfg.network,
      '--workspace', workspaceMount,
      ...(cfg.autoRemove ? ['--rm'] : []),
      '--',
      ...command.split(' '),
    ];

    try {
      const { stdout, stderr } = await execFileAsync(this.binaryPath, args, {
        timeout: 120_000,
      });
      return { stdout, stderr, exitCode: 0, durationMs: Date.now() - start };
    } catch (err: unknown) {
      const e = err as { stdout?: string; stderr?: string; code?: number };
      return {
        stdout: e.stdout ?? '',
        stderr: e.stderr ?? String(err),
        exitCode: typeof e.code === 'number' ? e.code : 1,
        durationMs: Date.now() - start,
      };
    }
  }
}

// ─────────────────────────────────────────────────────────────
// DOCKERODE FALLBACK
// Pure Node.js Docker API — no Rust binary required
// Used when ZeroClaw bridge complexity > 1 day
// ─────────────────────────────────────────────────────────────

export class DockerodeRuntime implements IContainerRuntime {
  readonly name = 'dockerode';

  async isAvailable(): Promise<boolean> {
    try {
      // TODO: const Docker = (await import('dockerode')).default;
      // await new Docker().ping();
      return false; // placeholder until dockerode installed
    } catch {
      return false;
    }
  }

  async run(
    _command: string,
    _workspaceMount: string,
    _config?: Partial<ContainerConfig>,
  ): Promise<ContainerRunResult> {
    // TODO Phase 3 fallback:
    // Create container with memory/cpu limits, mount workspace, run command
    // See dockerode docs: https://github.com/apocas/dockerode
    throw new Error('DockerodeRuntime not yet implemented');
  }
}

// ─────────────────────────────────────────────────────────────
// FACTORY — selects runtime from spike result
// ─────────────────────────────────────────────────────────────

export function createContainerRuntime(
  spikeResult: ZeroClawSpikeResult,
  opts?: { zeroClawBinaryPath?: string },
): IContainerRuntime {
  const kind = resolveContainerRuntime(spikeResult);

  switch (kind) {
    case 'zeroclaw':
      return new ZeroClawRuntime(opts?.zeroClawBinaryPath);
    case 'dockerode':
      return new DockerodeRuntime();
    case 'none':
      throw new Error(
        'Container runtime unavailable: run the Phase 3 Day-1 spike first. ' +
        'See docs/MASTER_PLAN.md §5.2',
      );
  }
}

// ─────────────────────────────────────────────────────────────
// SPIKE RUNNER
// Run on Day 1 of Phase 3. Sets the runtime kind for all phases.
// Success = "echo hello" runs in container, stdout === "hello\n"
// ─────────────────────────────────────────────────────────────

export interface SpikeResult {
  outcome: ZeroClawSpikeResult;
  method: string;
  notes: string;
  durationMs: number;
}

export async function runZeroClawSpike(binaryPath?: string): Promise<SpikeResult> {
  const start = Date.now();
  const runtime = new ZeroClawRuntime(binaryPath);

  if (!(await runtime.isAvailable())) {
    return {
      outcome: 'too-complex',
      method: 'none',
      notes: 'ZeroClaw binary not found. Fallback: use dockerode.',
      durationMs: Date.now() - start,
    };
  }

  try {
    const result = await runtime.run('echo hello', '/tmp/spike-workspace');
    const success = result.exitCode === 0 && result.stdout.trim() === 'hello';

    return {
      outcome: success ? 'clean' : 'needs-shim',
      method: 'subprocess',
      notes: success
        ? 'ZeroClaw subprocess works cleanly. Use ZeroClawRuntime.'
        : `Unexpected output: "${result.stdout.trim()}". Investigate shim options.`,
      durationMs: Date.now() - start,
    };
  } catch (err) {
    return {
      outcome: 'needs-shim',
      method: 'unknown',
      notes: `Failed: ${String(err)}. Investigate shim options.`,
      durationMs: Date.now() - start,
    };
  }
}
