const BASE = "https://hashscan.io/testnet";

/** `0.0.1234@1700000000.123456789` -> `0.0.1234-1700000000-123456789` (the form HashScan accepts). */
export function normalizeTransactionId(id: string): string {
  if (!id.includes("@")) return id;
  const [account, ts] = id.split("@");
  const [seconds, nanos] = ts.split(".");
  return `${account}-${seconds}-${nanos ?? "0"}`;
}

export const hashscanTxUrl = (transactionId: string) => `${BASE}/transaction/${normalizeTransactionId(transactionId)}`;
export const hashscanTopicUrl = (topicId: string) => `${BASE}/topic/${topicId}`;
export const hashscanScheduleUrl = (scheduleId: string) => `${BASE}/schedule/${scheduleId}`;
export const hashscanAccountUrl = (accountId: string) => `${BASE}/account/${accountId}`;
