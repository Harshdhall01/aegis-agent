import { describe, expect, it } from "vitest";
import { upsertEnvVar } from "./env.js";

describe("upsertEnvVar", () => {
  it("replaces an existing empty value and leaves other lines alone", () => {
    const out = upsertEnvVar("A=1\nHCS_TOPIC_ID=\nB=2\n", "HCS_TOPIC_ID", "0.0.123");
    expect(out).toBe("A=1\nHCS_TOPIC_ID=0.0.123\nB=2\n");
  });
  it("replaces an existing value", () => {
    expect(upsertEnvVar("HCS_TOPIC_ID=0.0.1\n", "HCS_TOPIC_ID", "0.0.2")).toBe("HCS_TOPIC_ID=0.0.2\n");
  });
  it("appends when missing, adding a newline if needed", () => {
    expect(upsertEnvVar("A=1", "X", "2")).toBe("A=1\nX=2\n");
    expect(upsertEnvVar("A=1\n", "X", "2")).toBe("A=1\nX=2\n");
    expect(upsertEnvVar("", "X", "2")).toBe("X=2\n");
  });
  it("keeps CRLF endings of other lines (Windows)", () => {
    expect(upsertEnvVar("A=1\r\nHCS_TOPIC_ID=\r\nB=2\r\n", "HCS_TOPIC_ID", "0.0.9")).toBe(
      "A=1\r\nHCS_TOPIC_ID=0.0.9\r\nB=2\r\n",
    );
  });
  it("does not match a key that merely has the same prefix", () => {
    expect(upsertEnvVar("HCS_TOPIC_ID_OLD=5\n", "HCS_TOPIC_ID", "7")).toBe("HCS_TOPIC_ID_OLD=5\nHCS_TOPIC_ID=7\n");
  });
});
