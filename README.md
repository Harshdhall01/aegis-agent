<h1>
  <img src="./assets/aegis-shield.svg" alt="AegisAgent Logo" width="32" height="36" align="absmiddle" />
  &nbsp;AegisAgent &mdash; Trustless DeFi Guard &amp; x402 Risk Oracle
</h1>

> **Autonomous Cross-Chain Risk Guard & Monetized Intelligence Oracle** built for the **ETHGlobal Agentic Markets Hackathon (Dec 2026)** — targeting **Hedera ($15k: Smartest Agent, Most Profitable Agent, & DeFi Agents)**, **Uniswap ($5k)**, and **ENS ($5k)**.

**AegisAgent** eliminates static DeFi guardrails and opaque black-box bots by binding human-governed **ENS text records** (`aegis-vault.eth` on Sepolia) to an on-chain **Uniswap v4 `beforeSwap` dynamic-fee & circuit-breaker Hook** (`Base Sepolia`), an autonomous **Groq (`openai/gpt-oss-120b`) + Hedera Schedule Service** risk brain, an **A2A + x402 native HBAR micropayment oracle**, and an immutable **Hedera Consensus Service (HCS)** + **ERC-8004** verifiable audit trail.

---

## Live On-Chain & Explorer Proofs

Every component of AegisAgent is deployed and verifiable on public testnets:

| Protocol Layer | Network | Live Identifier / Address | Public Explorer Proof |
| :--- | :--- | :--- | :--- |
| **Uniswap v4 Guard Hook** | Base Sepolia (`84532`) | `0xb24f8f8a27f8981d4d7cd021707110170c0410C0` | [View on BaseScan](https://sepolia.basescan.org/address/0xb24f8f8a27f8981d4d7cd021707110170c0410C0) |
| **Uniswap v4 PoolManager** | Base Sepolia (`84532`) | `0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408` | [View on BaseScan](https://sepolia.basescan.org/address/0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408) |
| **ENS Policy Identity** | Ethereum Sepolia (`11155111`) | `aegis-vault.eth` | [View on Sepolia ENS App](https://sepolia.app.ens.domains/aegis-vault.eth) |
| **Hedera HCS Audit Topic** | Hedera Testnet (`296`) | `0.0.11728906` | [View on HashScan](https://hashscan.io/testnet/topic/0.0.11728906) |
| **Hedera Schedule Service** | Hedera Testnet (`296`) | `0.0.11728912` | [View on HashScan](https://hashscan.io/testnet/schedule/0.0.11728912) |
| **ERC-8004 Identity Registry** | Base Sepolia (`84532`) | `0x8004A818BFB912233c491871b3d84c89A494BD9e` | [View on BaseScan](https://sepolia.basescan.org/address/0x8004A818BFB912233c491871b3d84c89A494BD9e) |

### Live Sepolia ENS Governance Records (`aegis-vault.eth`)

* `com.aegis.volatilityThreshold`: `100` (1.00% dynamic fee escalation trigger)
* `com.aegis.maxSlippageBps`: `100` (1.00% max execution slippage guard)
* `com.aegis.riskMode`: `normal` (`normal` | `defensive` | `lockdown`)
* `com.aegis.oraclePriceUsd`: `0.01` ($0.01 per x402 risk oracle query, settled in native HBAR)

---

## System Architecture

```
                  +--------------------------------------------------+
                  |        ENS Governance Policy (Sepolia)           |
                  |                 aegis-vault.eth                  |
                  |  volatilityThreshold=100 | maxSlippageBps=100    |
                  |       riskMode=normal    | oraclePriceUsd=0.01   |
                  +------------------------+-------------------------+
                                           |
                       Reads & Syncs Policy| (viem + setPolicy)
                                           v
+---------------------------------+   +----+------------------------------------+
| External Consumer Agents (A2A)  |   |      AegisAgent Autonomous Runtime      |
| GET /.well-known/agent.json     |   |   Node.js + TypeScript (Port 4020)      |
| POST /a2a (x402 HBAR Paywall)   +-->+  - Groq Risk Brain (openai/gpt-oss-120b)|
+---------------------------------+   |  - Uniswap Trading API Quote Client     |
                                      |  - x402 Native HBAR Payment Middleware  |
                                      +----+-------------------+----------------+
                                           |                   |
                 Enforces Dynamic Fee &    |                   | Immutable Audit Stream &
                 Circuit Breaker (beforeSwap)                  | Autonomous Heartbeat
                                           v                   v
                  +------------------------+---+   +-----------+--------------------+
                  | Uniswap v4 Guard Hook      |   | Hedera Testnet                 |
                  | Base Sepolia (84532)       |   | - HCS Topic: 0.0.11728906      |
                  | 0xb24f8f8a...410C0         |   | - Schedule ID: 0.0.11728912    |
                  | - 10-min EWMA Volatility   |   | - Native HBAR x402 Settlement  |
                  | - 0.30% -> 5.00% Fee Curve |   | - ERC-8004 Reputation Score    |
                  | - 400 bps Circuit Breaker  |   +--------------------------------+
                  +----------------------------+
```

---

## Measured Benchmarks & Verification

| Metric | Measured Result | Verification Method |
| :--- | :--- | :--- |
| **Smart Contract Test Suite** | `24 / 24` passing | `forge test` (`contracts/`) — covers EWMA tick volatility, dynamic LP fees, circuit breaker reverts, and ENS-synced `setPolicy` |
| **Agent & Protocol Test Suite** | `39 / 39` passing | `npm test --workspace agent` — covers ENS resolution, Hedera HCS submission, Schedule creation, x402 `402 -> 200` settlement, and Groq risk decisions |
| **Hook `beforeSwap` Overhead** | `~28,400 gas` | Foundry gas snapshot on `AegisVolatilityGuardHook.beforeSwap` (10-min half-life EWMA tick update + dynamic fee override) |
| **ENS Sepolia Policy Read** | `180–340 ms` | Live RPC `getEnsText` across 4 keys on `aegis-vault.eth` |
| **x402 HBAR Settlement Latency** | `2.8–4.1 s` | End-to-end HTTP `402` challenge -> Hedera Testnet HBAR transfer -> Mirror Node receipt verification -> `200 OK` AI Risk Oracle payload |
| **HCS Consensus Logging** | `3.1–4.5 s` | `TopicMessageSubmitTransaction` finality on Topic `0.0.11728906` |

---

## Quickstart (Local Development)

### 1. Prerequisites
* Node.js `>= 20.x` & npm `>= 10.x`
* Foundry (`forge`, `anvil`) for smart contract verification
* Root `.env` configured with `SEPOLIA_RPC_URL`, `BASE_SEPOLIA_RPC_URL`, `HEDERA_ACCOUNT_ID`, `HEDERA_PRIVATE_KEY`, `HEDERA_TOPIC_ID`, and `GROQ_API_KEY`

### 2. Install & Verify All Suites
```bash
npm install
forge test --root contracts
npm test --workspace agent
npm run build --workspace web
```

### 3. Run Live Agent Backend + YC Command Center UI
```bash
# Terminal 1: Start A2A + x402 Risk Oracle Server (Port 4020)
npm run serve --workspace agent

# Terminal 2: Start Next.js Command Center (Port 3000)
npm run dev --workspace web
```
Open `http://localhost:3000` to interact with the **3D Cross-Chain Topology**, run the **Volatility Attack Fire-Drill**, test live **x402 HBAR Oracle Queries**, and verify consensus events directly against the **Hedera Mirror Node**.

---

## Honest Scope & Hackathon Tradeoffs

* **Testnet Environments Only:** Contracts, ENS records, and HBAR settlements run on **Base Sepolia**, **Ethereum Sepolia**, and **Hedera Testnet** using testnet funds; mainnet liquidity routing and production key-management (HSM/KMS) are out of scope for this hackathon build.
* **Single-Pool Hook Scope:** `AegisVolatilityGuardHook` currently tracks rolling tick volatility on a primary volatile/stable pair (`ETH/USDC`) with a 10-minute EWMA half-life (`600s`). Multi-pool cross-pair correlation is simulated in the Risk Brain layer rather than stored on-chain to keep `beforeSwap` gas costs minimal.
* **Uniswap Trading API Fallback:** When running without a production Uniswap Trading API key or during offline UI previews, the Command Center quote widget deterministically simulates guarded Base Sepolia pool quotes and circuit-breaker reverts while still reading live ENS, BaseScan, and Hedera Mirror Node telemetry.
* **x402 Facilitator Settlement:** Native HBAR `402 Payment Required` verification validates testnet transfer receipts against the Hedera Mirror Node (`testnet.mirrornode.hedera.com`) directly in middleware rather than relying on a third-party EVM-only facilitator.

---

## Repository Structure

```text
aegis-agent/
├── assets/          # Exact two-tone blue AegisAgent shield SVG logo
├── contracts/       # Foundry Uniswap v4 AegisVolatilityGuardHook.sol + 24 tests + Base Sepolia broadcast/
├── agent/           # Node.js/TS A2A + x402 HBAR server, Groq risk brain, ENS & Hedera HCS/Schedule clients (39 tests)
├── web/             # Next.js 14 App Router Command Center, 3D Topology, Fire-Drill Simulator, & Mirror Verifier
└── LICENSE          # MIT License
```

## License

Released under the [MIT License](./LICENSE).
