import {
  AccountId,
  PrivateKey,
  ScheduleId,
  TopicId,
  TransactionId,
  type Transaction,
} from "@hiero-ledger/sdk";
import type { HederaExecutor } from "./client.js";

/** In-memory stand-in for the network layer: records every transaction and fakes the receipts. */
export function createFakeExecutor() {
  const key = PrivateKey.generateECDSA();
  const sent: Transaction[] = [];
  let seq = 0;
  const exec: HederaExecutor = {
    operatorAccountId: AccountId.fromString("0.0.1234"),
    operatorPublicKey: key.publicKey,
    async send(tx) {
      sent.push(tx);
      seq += 1;
      const transactionId = TransactionId.generate(AccountId.fromString("0.0.1234")).toString();
      const receipt = {
        topicId: TopicId.fromString("0.0.5001"),
        topicSequenceNumber: { toString: () => String(seq) },
        scheduleId: ScheduleId.fromString("0.0.6001"),
        scheduledTransactionId: TransactionId.generate(AccountId.fromString("0.0.1234")),
      };
      return { transactionId, receipt: receipt as never };
    },
    close: () => {},
  };
  return { exec, key, sent };
}
