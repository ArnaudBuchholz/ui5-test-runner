import { it, expect, vi } from 'vitest';

const { SHUTDOWN_GRACE_MS } = await vi.importActual<{ SHUTDOWN_GRACE_MS: number }>('./Exit.js');
const { SIGKILL_GRACE_MS } = await vi.importActual<{ SIGKILL_GRACE_MS: number }>('./Process.js');

it('keeps the shutdown deadline longer than the child SIGKILL grace, so a stalled child is reaped before the shutdown is force-exited', () => {
  expect(SHUTDOWN_GRACE_MS).toBeGreaterThan(SIGKILL_GRACE_MS);
});
