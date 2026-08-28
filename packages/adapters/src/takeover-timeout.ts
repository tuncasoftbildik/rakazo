import { type JobPublisher, runContinueJob, runTakeoverTimeoutJob } from "@rakazo/adapter-kit";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";

export const DEFAULT_TAKEOVER_WAIT_MS = 5 * 60 * 1000;

/**
 * How long a run may sit in `waiting_takeover` before it gives up on the human.
 *
 * A parked run is otherwise resumed only by a control *release*, so a user who
 * never takes the screen — or takes it and never hands it back — leaves the run
 * waiting forever. This bound is the backstop for every such path.
 */
export function takeoverWaitMs(): number {
  const raw = Number(process.env.TAKEOVER_WAIT_TIMEOUT_MS ?? DEFAULT_TAKEOVER_WAIT_MS);
  return Number.isFinite(raw) && raw >= 30_000 ? raw : DEFAULT_TAKEOVER_WAIT_MS;
}

/**
 * Arm the backstop as the run parks. Mirrors `scheduleComputerControlExpiry`:
 * a queue hiccup must not fail the turn, because the run is already durable and
 * the operator can still release the screen by hand.
 */
export async function scheduleTakeoverTimeout(
  jobs: JobPublisher,
  runId: string,
  now = new Date(),
): Promise<void> {
  try {
    await jobs.enqueue(runTakeoverTimeoutJob(runId, new Date(now.getTime() + takeoverWaitMs())));
  } catch (error) {
    console.error("takeover timeout enqueue", error);
  }
}

/**
 * Resume a run that is still parked on a takeover nobody answered. Mirrors the
 * `skipped` release path so the agent continues with the same prompt note it
 * would get if the user had declined the handoff outright.
 */
export async function timeoutRunTakeover(
  deps: { prisma: PrismaClient; jobs: JobPublisher; events: ThreadEvents },
  runId: string,
): Promise<boolean> {
  const run = await deps.prisma.run.findUnique({ where: { id: runId } });
  if (!run || run.status !== "waiting_takeover") return false;

  // Losing this flip means another worker (or a real release) resumed the run
  // first; the continuation is theirs to enqueue, not ours.
  const resumed = await deps.prisma.run.updateMany({
    where: { id: runId, status: "waiting_takeover" },
    data: { status: "queued", checkpoint: "takeover-skipped" },
  });
  if (resumed.count !== 1) return false;

  await deps.events.append({
    workspaceId: run.workspaceId,
    threadId: run.threadId,
    botId: run.botId,
    runId,
    type: "computer.takeover.timeout",
    payload: { waitedMs: takeoverWaitMs() },
  });
  await deps.jobs.enqueue(runContinueJob(runId));
  return true;
}
