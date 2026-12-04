# AegisAgent: agent service

TypeScript service. Phase 3a covers the ENS-governed policy loop, Phase 3b the Hedera audit trail and on-chain scheduling, Phase 3c the Uniswap quote client + Groq AI brain, Phase 3d the A2A + x402 paid oracle server, and Phase 3e ERC-8004 identity and HCS-backed reputation:

```
ENS text records (Sepolia)  ->  validate  ->  hook.setPolicy (Base Sepolia)
```

| Piece | File |
|---|---|
| Env loading and validation | `src/config.ts` |
| ENS records to validated policy (bad values fall back to safe defaults) | `src/policy/ensPolicy.ts` |
| Hook ABI + viem client (read policy, pool status, sync) | `src/hook/` |
| CLIs | `src/cli/readPolicy.ts`, `src/cli/syncPolicy.ts` |

## ENS records

Set these text records on your ENS name (default `aegis-vault.eth`, Sepolia):

| Key | Example | Meaning |
|---|---|---|
| `com.aegis.volatilityThreshold` | `100` | Elevated-volatility threshold in bps. The circuit breaker trips at 4x this value |
| `com.aegis.maxSlippageBps` | `100` | Max price-limit slippage allowed while volatility is elevated |
| `com.aegis.riskMode` | `normal` | `normal`, `defensive` (thresholds halved) or `lockdown` (no swaps) |
| `com.aegis.oraclePriceUsd` | `0.01` | Price the x402 risk oracle charges per query (used by A2A + x402 server) |

## Commands

Needs `SEPOLIA_RPC_URL`, `HOOK_ADDRESS` and a signer key in the root `.env`.

```bash
npm test --workspace agent                # unit tests
npm run read-policy --workspace agent     # dry run: ENS vs on-chain, no transaction
npm run sync-policy --workspace agent     # push ENS policy to the hook if it changed
```

## Hedera audit trail and Schedule Service (Phase 3b)

Uses the Hiero JS SDK (`@hiero-ledger/sdk`, the renamed `@hashgraph/sdk`; the old package stopped at 2.81.0).

| Piece | File |
|---|---|
| Topic creation (submit key = agent key, so only AegisAgent can write) and audit logger | `src/hedera/audit.ts` |
| Event envelope (`{v, app, type, ts, data}`, always fits one 1024-byte HCS message) | `src/hedera/auditEvents.ts` |
| Read the log back from the public mirror node | `src/hedera/mirror.ts` |
| On-chain "cron": `ScheduleCreateTransaction` wrapping an HCS message, `waitForExpiry = true` | `src/hedera/schedule.ts` |
| HashScan link builders | `src/hedera/hashscan.ts` |

Event types: `agent_boot`, `market_scan`, `ens_policy_check`, `policy_sync`, `uniswap_quote`, `risk_decision`,
`x402_receipt`, `x402_oracle_query`, `erc8004_feedback`, `scheduled_risk_check`.

How the scheduled check works: the agent creates a schedule whose inner transaction is an HCS message. At the due
time the Hedera network itself submits that message (no off-chain timer involved). The agent sees it arrive on the
topic, runs its risk scan, and schedules the next one.

Needs `HEDERA_ACCOUNT_ID` and `HEDERA_PRIVATE_KEY` in the root `.env`.

```bash
npm run hedera-setup --workspace agent          # creates the topic, saves HCS_TOPIC_ID to .env, logs agent_boot
npm run audit-run --workspace agent -- 120      # real cycle: ENS check -> HCS -> schedule in 120s -> HCS
npm run audit-tail --workspace agent -- 10      # read the last 10 messages from the mirror node
```

## Groq Risk Brain, A2A + x402 Paid Oracle & ERC-8004 Reputation (Phases 3c–3e)

| Piece | File |
|---|---|
| Uniswap Trading API quote client (with safe testnet fallback) | `src/uniswap/uniswapClient.ts` |
| Groq AI risk evaluator bounded by deterministic ENS floors | `src/brain/marketBrain.ts` |
| A2A Agent Card (`/.well-known/agent.json`), JSON-RPC `/a2a`, and Hedera HBAR x402 gate | `src/a2a/` |
| ERC-8004 Identity & Reputation client, EIP-191 `feedbackAuth`, and HCS-anchored proof builder | `src/erc8004/` |

```bash
npm run brain-run --workspace agent                         # one live ENS -> Hook -> Quote -> Groq -> HCS cycle
npm run serve --workspace agent                             # start A2A + x402 HTTP server on PORT (default 4020)
npm run x402-demo --workspace agent                         # end-to-end 402 -> Hedera HBAR settlement -> 200 OK demo
npm run erc8004-register --workspace agent -- --dry-run     # preview ERC-8004 registration URI (omit --dry-run to tx)
npm run erc8004-feedback --workspace agent                  # sign feedbackAuth & anchor reputation proof on HCS
```
