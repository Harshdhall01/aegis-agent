import { describe, expect, it, vi } from "vitest";
import { fetchAuditMessages } from "./mirror.js";
import { encodeAuditEvent } from "./auditEvents.js";

const b64 = (s: string) => Buffer.from(s).toString("base64");

describe("fetchAuditMessages", () => {
  it("decodes base64 messages and flags foreign ones", async () => {
    const ours = encodeAuditEvent({ type: "market_scan", data: { vol: 5 } }).text;
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          messages: [
            { sequence_number: 2, consensus_timestamp: "1.2", payer_account_id: "0.0.1234", message: b64(ours) },
            { sequence_number: 1, consensus_timestamp: "1.1", message: b64("random text") },
          ],
        }),
        { status: 200 },
      ),
    );
    const records = await fetchAuditMessages("0.0.5001", { limit: 2, fetchImpl: fetchImpl as never });

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.5001/messages?limit=2&order=desc",
    );
    expect(records[0]).toMatchObject({ sequenceNumber: 2, payerAccountId: "0.0.1234" });
    expect(records[0].envelope?.type).toBe("market_scan");
    expect(records[1].envelope).toBeNull();
    expect(records[1].raw).toBe("random text");
  });

  it("throws on HTTP errors and tolerates an empty topic", async () => {
    const bad = vi.fn(async () => new Response("nope", { status: 404 }));
    await expect(fetchAuditMessages("0.0.1", { fetchImpl: bad as never })).rejects.toThrow(/404/);
    const empty = vi.fn(async () => new Response("{}", { status: 200 }));
    await expect(fetchAuditMessages("0.0.1", { fetchImpl: empty as never })).resolves.toEqual([]);
  });
});
