<h1>
  <img src="./assets/aegis-shield.svg" alt="AegisAgent Logo" width="30" height="34" align="absmiddle" />
  &nbsp;AegisAgent
</h1>

**Static AMM pools bleed LP value during flash volatility, while autonomous bots lack human-enforced permission boundaries.** In a deterministic 20-swap volatile replay (`15` calm swaps, `5` flash-toxic swaps up to `455 bps`), **AegisAgent reduced toxic LP extraction by `99.8%` (`$9,880.00` saved vs. a static `0.30%` pool) while charging `0%` extra fee on `100%` of normal swaps.**

> **"An AI agent can protect an LP pool, but it can never exceed the permissions its human delegated."**

---

## Why Each Piece Exists

1. **ENS (`aegis-vault.eth`, `guard.aegis-vault.eth`, `oracle.aegis-vault.eth`) â€” Human Policy & Delegated Rights:**
   * Vault owners publish risk bounds (`com.aegis.volatilityThreshold=100`, `com.aegis.maxSlippageBps=100`, `com.aegis.riskMode=normal`, `com.aegis.oraclePriceUsd=0.01`), **ENSIP-25** bidirectional ERC-8004 identity (`agent-registration[0x8004A818BFB912233c491871b3d84c89A494BD9e][1]`), **ENSIP-26** `agent-context`, **ENSIP-28** `agent-accounts`, and **ENSIP-31** `payment` records.
   * **Enhanced Access Control (EAC)** in `AegisPermissionedResolver.sol` restricts the autonomous agent key exclusively to updating `com.aegis.riskMode`â€”any attempt by the agent key to raise `volatilityThreshold` or `maxSlippageBps` reverts on-chain (`EACUnauthorized`).
2. **Uniswap v4 Hook (`AegisVolatilityGuardHook` + `AegisGuardEngineV2`) â€” On-Chain Enforcement:**
   * Enforces dynamic LP fees (`0.30%` to a strict `5.00%` hard cap), direction-aware toxic-flow surcharges, transient-storage (`EIP-1153`) same-block multi-swap surge guards, a `400 bps` circuit breaker, `riskMode` cooldowns, and `1-hour` lockdown auto-expiry directly inside `beforeSwap` on Base Sepolia.
3. **Hedera (HCS + Schedule Service + Native HBAR x402-style Flow) â€” Supporting Verifiable Proof & Monetization:**
   * Logs every policy check, risk decision, and paid oracle query to immutable **Hedera Consensus Service (HCS)** Topic `0.0.11728906`, schedules periodic checks via **Hedera Schedule Service** `0.0.11728912`, and gates A2A risk queries behind an HTTP `402` native HBAR payment flow.

---

## Live On-Chain & Explorer Proofs

| Component | Network | Identifier / Address | Explorer Link |
| :--- | :--- | :--- | :--- |
| **Uniswap v4 Guard Hook** | Base Sepolia (`84532`) | `0xb24f8f8a27f8981d4d7cd021707110170c0410C0` | [BaseScan](https://sepolia.basescan.org/address/0xb24f8f8a27f8981d4d7cd021707110170c0410C0) |
| **Uniswap v4 PoolManager** | Base Sepolia (`84532`) | `0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408` | [BaseScan](https://sepolia.basescan.org/address/0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408) |
| **ENS Policy & Subnames** | Ethereum Sepolia (`11155111`) | `aegis-vault.eth` | [Sepolia ENS App](https://sepolia.etherscan.io/address/0x82B42176E79111D4c9218f3a828030b226e42615) |
| **ERC-8004 Identity Registry** | Base Sepolia (`84532`) | `0x8004A818BFB912233c491871b3d84c89A494BD9e` | [BaseScan](https://sepolia.basescan.org/address/0x8004A818BFB912233c491871b3d84c89A494BD9e) |
| **Hedera HCS Audit Topic** | Hedera Testnet (`296`) | `0.0.11728906` | [HashScan](https://hashscan.io/testnet/topic/0.0.11728906) |
| **Hedera Schedule Service** | Hedera Testnet (`296`) | `0.0.11728912` | [HashScan](https://hashscan.io/testnet/schedule/0.0.11728912) |
| **Live Web Dashboard** | Vercel | `https://aegis-agent-psi.vercel.app/` | [Open App](https://aegis-agent-psi.vercel.app/) |

---

## Reproducible Benchmarks & Verification Commands

1. **Smart Contract Unit, EAC, & Fuzz/Invariant Suite (`contracts/`):**
   ```bash
   forge test --root contracts -vv
   ```
   *Verifies `AegisVolatilityGuardHook` (`24` tests), `AegisPermissionedResolver` EAC delegation & rejection (`3` tests), and `AegisGuardEngineV2` EIP-712 signing, lockdown auto-expiry, & fuzz fee-cap invariants (`3` tests) â€” `30/30` passing.*

2. **Agent Integration Suite (`agent/`):**
   ```bash
   npm test --workspace agent
   ```
   *Verifies `39/39` tests across ENS policy resolution, Hedera HCS/Schedule clients, Groq risk brain fallback/structured output, and A2A + native HBAR x402 payment flow.*

3. **Independent On-Chain, Mirror Node & Volatile Replay Verifier (No Agent Runtime Required):**
   ```bash
   npx tsx agent/src/demo/runAllVerifications.ts
   ```
   *Reads Sepolia ENS records, Base Sepolia Hook state, and Hedera Testnet Mirror Node messages directly via public RPCs/APIs, and reproduces the 20-swap volatile replay numbers (`99.8%` toxic LP loss reduction, `100%` calm swaps at `0%` extra fee).*

4. **Web Production Build (`web/`):**
   ```bash
   npm run build --workspace web
   ```

---

## Honest Security & Scope Boundaries

* **Delegation & Relay Boundary:** *"EAC protects ENS records only. The relay to Base is a trusted step, bounded by the hook's hard limits."* Even if an off-chain relay or LLM outputs an aggressive policy update, `AegisGuardEngineV2` / `AegisVolatilityGuardHook` enforces an immutable `5.00%` (`50_000`) fee ceiling, `riskMode` cooldowns, and a `1-hour` lockdown auto-expiry on-chain.
* **Testnet-Only Scope:** All contracts, ENS records, and HBAR transfers run on **Ethereum Sepolia**, **Base Sepolia**, and **Hedera Testnet**.
* **Single-Pool Focus & False Positives:** Volatility tracking operates on a single `ETH/USDC` pool using a 10-minute EWMA tick delta; legitimate large organic trades during sudden macro news can trigger elevated fees or temporary breaker reverts (`[SIMULATED]` in the dashboard's Fire-Drill toggle when triggered manually via UI).
* **Uniswap Builder Feedback:** Concrete friction points and improvement proposals from integrating the Uniswap Trading API and v4 hooks are documented in [`FEEDBACK.md`](./FEEDBACK.md).

