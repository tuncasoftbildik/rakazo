import { describe, expect, test } from "vitest";

import { usageEventFrom } from "./usage-event.js";

describe("usageEventFrom", () => {
  test("carries cache token counts and cost through from the provider usage", () => {
    const event = usageEventFrom(
      { input: 100, output: 20, cacheRead: 900, cacheWrite: 5, cost: { total: 0.0123 } },
      "google",
      "gemini-3.7-flash",
    );

    expect(event).toEqual({
      type: "usage",
      inputTokens: 100,
      outputTokens: 20,
      cacheReadTokens: 900,
      cacheWriteTokens: 5,
      costUsd: 0.0123,
      provider: "google",
      model: "gemini-3.7-flash",
    });
  });

  test("defaults cache counts and cost to zero when the provider omits them", () => {
    const event = usageEventFrom({ input: 7, output: 3 }, "openai-compatible", "qwen3.8-max");

    expect(event.cacheReadTokens).toBe(0);
    expect(event.cacheWriteTokens).toBe(0);
    expect(event.costUsd).toBe(0);
  });
});
