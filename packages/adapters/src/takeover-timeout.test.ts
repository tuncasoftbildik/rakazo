import {
  type JobPublisher,
  runTakeoverTimeoutJob,
  runTakeoverTimeoutJobKey,
} from "@rakazo/adapter-kit";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_TAKEOVER_WAIT_MS,
  scheduleTakeoverTimeout,
  takeoverWaitMs,
  timeoutRunTakeover,
} from "./takeover-timeout.js";

const PARKED_RUN = {
  id: "run-1",
  workspaceId: "ws-1",
  botId: "bot-1",
  threadId: "thread-1",
  status: "waiting_takeover",
};

function harness(run: Record<string, unknown> | null, updated = 1) {
  const updateMany = vi.fn(async () => ({ count: updated }));
  const prisma = {
    run: { findUnique: vi.fn(async () => run), updateMany },
    // biome-ignore lint/suspicious/noExplicitAny: test stub
  } as any as PrismaClient;
  const enqueue = vi.fn(async () => undefined);
  const jobs = { enqueue } as unknown as JobPublisher;
  const append = vi.fn(async () => undefined);
  const events = { append } as unknown as ThreadEvents;
  return { prisma, jobs, events, updateMany, enqueue, append };
}

describe("takeoverWaitMs", () => {
  it("falls back to the default when the override is not a usable duration", () => {
    const previous = process.env.TAKEOVER_WAIT_TIMEOUT_MS;
    process.env.TAKEOVER_WAIT_TIMEOUT_MS = "not-a-number";
    expect(takeoverWaitMs()).toBe(DEFAULT_TAKEOVER_WAIT_MS);
    if (previous === undefined) delete process.env.TAKEOVER_WAIT_TIMEOUT_MS;
    else process.env.TAKEOVER_WAIT_TIMEOUT_MS = previous;
  });
});

describe("runTakeoverTimeoutJob", () => {
  it("keys the timeout by run so a re-parked run replaces its own pending timeout", () => {
    const at = new Date("2026-08-28T10:00:00.000Z");

    expect(runTakeoverTimeoutJob("run-1", at)).toEqual({
      name: "run.takeover-timeout",
      payload: { runId: "run-1" },
      availableAt: at,
      replaceKey: runTakeoverTimeoutJobKey("run-1"),
    });
  });
});

describe("scheduleTakeoverTimeout", () => {
  it("arms the timeout one wait window after the run parks", async () => {
    const enqueue = vi.fn(async () => undefined);
    const now = new Date("2026-08-28T10:00:00.000Z");

    await scheduleTakeoverTimeout({ enqueue } as unknown as JobPublisher, "run-1", now);

    expect(enqueue).toHaveBeenCalledWith(
      runTakeoverTimeoutJob("run-1", new Date(now.getTime() + takeoverWaitMs())),
    );
  });

  it("does not let a failed enqueue take the run down with it", async () => {
    const enqueue = vi.fn(async () => {
      throw new Error("queue unreachable");
    });

    await expect(
      scheduleTakeoverTimeout({ enqueue } as unknown as JobPublisher, "run-1"),
    ).resolves.toBeUndefined();
  });
});

describe("timeoutRunTakeover", () => {
  it("resumes a run still parked on takeover as skipped and queues it to continue", async () => {
    const h = harness(PARKED_RUN);

    const resumed = await timeoutRunTakeover(
      { prisma: h.prisma, jobs: h.jobs, events: h.events },
      "run-1",
    );

    expect(resumed).toBe(true);
    expect(h.updateMany).toHaveBeenCalledWith({
      where: { id: "run-1", status: "waiting_takeover" },
      data: { status: "queued", checkpoint: "takeover-skipped" },
    });
    expect(h.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ name: "run.continue", payload: { runId: "run-1" } }),
    );
  });

  it("records a takeover timeout event so the stall is traceable", async () => {
    const h = harness(PARKED_RUN);

    await timeoutRunTakeover({ prisma: h.prisma, jobs: h.jobs, events: h.events }, "run-1");

    expect(h.append).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-1",
        threadId: "thread-1",
        botId: "bot-1",
        runId: "run-1",
        type: "computer.takeover.timeout",
      }),
    );
  });

  it("leaves a run alone once it is no longer waiting for takeover", async () => {
    const h = harness({ ...PARKED_RUN, status: "completed" });

    const resumed = await timeoutRunTakeover(
      { prisma: h.prisma, jobs: h.jobs, events: h.events },
      "run-1",
    );

    expect(resumed).toBe(false);
    expect(h.updateMany).not.toHaveBeenCalled();
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it("does not queue a continuation when another worker won the same flip", async () => {
    const h = harness(PARKED_RUN, 0);

    const resumed = await timeoutRunTakeover(
      { prisma: h.prisma, jobs: h.jobs, events: h.events },
      "run-1",
    );

    expect(resumed).toBe(false);
    expect(h.enqueue).not.toHaveBeenCalled();
  });
});
