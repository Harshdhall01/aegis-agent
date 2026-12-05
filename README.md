<h1>
  <img src="./assets/aegis-shield.svg" alt="AegisAgent Shield Logo" width="32" height="36" align="absmiddle" />
  &nbsp;AegisAgent
</h1>

**An AI agent can protect an LP pool, but it can never exceed the permissions its human delegated, and here is the proof.**

In a deterministic 20-swap volatile replay (`15` calm swaps, `5` flash-toxic swaps up to `455 bps`), **AegisAgent reduced toxic LP extraction by `99.8%` (`$9,880.00` saved vs. `$9,902.50` lost on a static `0.30%` pool) while charging `0%` extra surcharge on `100%` (`15/15`) of normal swaps.**

* **Live Web Application:** [https://aegis-agent-psi.vercel.app/](https://aegis-agent-psi.vercel.app/)
* **Source Repository:** [https://github.com/Harshdhall01/aegis-agent](https://github.com/Harshdhall01/aegis-agent)

---

## Architecture & Bounded Protection Workflow

<p align="center">
  <img src="./assets/architecture.png" alt="AegisAgent Bounded Autonomous LP Protection Workflow" width="100%" />
</p>

1. **ENSv2 Policy Anchor & Delegated Rights (`aegis-vault.eth`, `guard.aegis-vault.eth`, `oracle.aegis-vault.eth`):**
   * Human vault owners set hard risk bounds (`com.aegis.volatilityThreshold=100`, `com.aegis.maxSlippageBps=100`, `com.aegis.riskMode=normal`, `com.aegis.oraclePriceUsd=0.01`), **ENSIP-25** bidirectional ERC-8004 identity (`agent-registration[0x8004A818BFB912233c491871b3d84c89A494BD9e][1]`), **ENSIP-26** `agent-context`, **ENSIP-28** `agent-accounts`, and **ENSIP-31** `payment` records.
   * **Enhanced Access Control (EAC)** in [`AegisPermissionedResolver.sol`](./contracts/src/AegisPermissionedResolver.sol) (`0x82B42176E79111D4c9218f3a828030b226e42615` on Sepolia) restricts the autonomous agent key exclusively to updating `com.aegis.riskMode`—any attempt by the agent key to alter `volatilityThreshold` or `maxSlippageBps` reverts on-chain (`EACUnauthorized`).
2. **Uniswap v4 Hook Enforcement (`AegisVolatilityGuardHook` + `AegisGuardEngineV2`):**
   * Enforces dynamic LP fees (`0.30%` base up to a strict `5.00%` hard cap), direction-aware toxic-flow surcharges, transient-storage (`EIP-1153`) same-block multi-swap surge guards, a `400 bps` circuit breaker, `riskMode` cooldowns, and a `1-hour` lockdown auto-expiry directly inside `beforeSwap` on Base Sepolia.
3. **Hedera Consensus, Scheduled Checks & Native HBAR x402 Flow:**
   * Logs every policy sync, risk evaluation, and paid A2A oracle query to immutable **Hedera Consensus Service (HCS)** Topic `0.0.11728906`, schedules periodic evaluations via **Hedera Schedule Service** `0.0.11728912`, and gates external agent risk queries behind an HTTP `402` native HBAR payment flow.

---

## Live On-Chain & Explorer Proofs

| Component | Network | Identifier / Address | Explorer Link |
| :--- | :--- | :--- | :--- |
| **Uniswap v4 Guard Hook** | Base Sepolia (`84532`) | `0xb24f8f8a27f8981d4d7cd021707110170c0410C0` | [BaseScan](https://sepolia.basescan.org/address/0xb24f8f8a27f8981d4d7cd021707110170c0410C0) |
| **Uniswap v4 PoolManager** | Base Sepolia (`84532`) | `0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408` | [BaseScan](https://sepolia.basescan.org/address/0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408) |
| **ENS EAC Permissioned Resolver** | Ethereum Sepolia (`11155111`) | `0x82B42176E79111D4c9218f3a828030b226e42615` | [Sepolia Etherscan](https://sepolia.etherscan.io/address/0x82B42176E79111D4c9218f3a828030b226e42615) |
| **ENS Policy & Subnames** | Ethereum Sepolia (`11155111`) | `aegis-vault.eth` (`guard.*`, `oracle.*`) | [Sepolia ENS App](https://sepolia.app.ens.domains/aegis-vault.eth) |
| **ERC-8004 Identity Registry** | Base Sepolia (`84532`) | `0x8004A818BFB912233c491871b3d84c89A494BD9e` | [BaseScan](https://sepolia.basescan.org/address/0x8004A818BFB912233c491871b3d84c89A494BD9e) |
| **Hedera HCS Audit Topic** | Hedera Testnet (`296`) | `0.0.11728906` | [HashScan](https://hashscan.io/testnet/topic/0.0.11728906) |
| **Hedera Schedule Service** | Hedera Testnet (`296`) | `0.0.11728912` | [HashScan](https://hashscan.io/testnet/schedule/0.0.11728912) |
| **Live Web Dashboard** | Vercel | `https://aegis-agent-psi.vercel.app/` | [Open App](https://aegis-agent-psi.vercel.app/) |

---

## Verified Test Suites & Reproduction Commands

All test suites, on-chain checks, and replay metrics can be reproduced directly from the repository root:

1. **Smart Contract Unit, EAC Delegation, & Fuzz/Invariant Suite (`30/30` passing):**
   ```bash
   forge test --root contracts -vv
   ```
   *Verifies `AegisVolatilityGuardHook` (`23` tests), `HookMiner` (`1` test), `AegisPermissionedResolver` EAC delegation & rejection (`3` tests), and `AegisGuardEngineV2` EIP-712 signing, lockdown auto-expiry, & 256-run fuzz fee-cap invariants (`3` tests).*

2. **Autonomous Agent & x402 Integration Suite (`39/39` passing):**
   ```bash
   npm test --workspace agent
   ```
   *Verifies ENS policy resolution, Hedera HCS/Schedule clients, Groq structured risk decisions with deterministic fallback, and A2A + native HBAR x402 payment settlement.*

3. **Independent On-Chain, Mirror Node & Volatile Replay Verifier:**
   ```bash
   npx tsx agent/src/demo/runAllVerifications.ts
   ```
   *Reads Sepolia `AegisPermissionedResolver` records, Base Sepolia `AegisVolatilityGuardHook` bytecode/policy state, and Hedera Testnet Mirror Node messages directly via public RPCs/APIs, and reproduces the 20-swap volatile replay (`99.8%` toxic LP loss reduction, `$9,880.00` saved vs. `$9,902.50` static `0.30%` pool, `15/15` calm swaps at `0%` extra surcharge).*

4. **Frontend Production Build:**
   ```bash
   npm run build --workspace web
   ```

---

## Honest Security, Relay & Simulation Boundaries

* **Delegation & Relay Boundary:** EAC protects ENS records on Sepolia (`0x82B42176E79111D4c9218f3a828030b226e42615`). Relaying policy changes to Base Sepolia is a bounded step enforced on-chain by the hook's hard `5.00%` (`50_000`) fee cap, `riskMode` cooldowns, and `1-hour` lockdown auto-expiry—no off-chain relay or LLM output can override those on-chain ceilings.
* **Testnet & Simulation Scope:** All contracts, ENS records, and HBAR transfers execute on **Ethereum Sepolia**, **Base Sepolia**, and **Hedera Testnet**. Interactive fire-drill stress tests and quote previews triggered via the web UI are explicitly labeled **`[SIMULATED]`** when executed against synthetic volatility spikes.
* **Single-Pool Scope:** Volatility tracking monitors a single `ETH/USDC` pool using a 10-minute EWMA tick delta; large organic trades during sudden macro events can temporarily trigger elevated dynamic fees or breaker reverts until volatility decays.
* **Uniswap Builder Feedback:** Concrete friction points and improvement proposals from integrating the Uniswap Trading API and v4 hooks are documented in [`FEEDBACK.md`](./FEEDBACK.md).

---

## 2.5-Minute Unedited Demo Video Flow (`1x` Speed, No Cuts)

* **0:00 – 0:20 | Thesis & Headline Replay Result:**
  * Show `README.md` opening thesis and architecture diagram alongside [`https://aegis-agent-psi.vercel.app/`](https://aegis-agent-psi.vercel.app/).
  * *Narration:* "An AI agent can protect an LP pool, but it can never exceed the permissions its human delegated. In our 20-swap volatile replay, AegisAgent cut toxic LP extraction by 99.8%—saving $9,880—while adding zero extra surcharge to all 15 calm swaps."
* **0:20 – 1:00 | External Agent Discovers via ENS & Pays via Native HBAR x402:**
  * Show `oracle.aegis-vault.eth` discovery + click **`Simulate x402 Query`** on the live dashboard (or show `npx tsx agent/src/demo/runAllVerifications.ts` output) and open the HashScan HCS receipt (`0.0.11728906`).
  * *Narration:* "A consumer agent resolves `oracle.aegis-vault.eth` via ENSIP-26 and ENSIP-31, receives an HTTP 402 invoice, settles in native HBAR on Hedera Testnet, and receives a verified risk quote logged immutably on HCS."
* **1:00 – 1:40 | Delegated `riskMode` Update vs. EAC Rejection:**
  * Run `forge test --root contracts --match-contract AegisPermissionedResolverTest -vv` in terminal showing `testAgentCanUpdateRiskModeUnderEAC` passing while `testAgentCannotExceedDelegatedPermissions` reverts on-chain (`EACUnauthorized`) when the agent tries to change `volatilityThreshold`.
  * *Narration:* "Under Enhanced Access Control on Sepolia, the agent key can switch `riskMode` to `defensive`, but any attempt to raise `volatilityThreshold` reverts on-chain."
* **1:40 – 2:20 | Side-by-Side Volatile Replay (`[SIMULATED]` Fire-Drill & Base Sepolia Hook):**
  * Trigger **`Run Volatility Attack Fire-Drill`** on [`https://aegis-agent-psi.vercel.app/`](https://aegis-agent-psi.vercel.app/) and click **`Get Quote`** to show the `beforeSwap` dynamic fee surge and `400 bps` circuit breaker blocking toxic flow on Base Sepolia (`0xb24f8f8a...410C0`).
* **2:20 – 2:40 | Honest Boundaries & Live Explorer Proofs:**
  * Highlight the honest security boundaries in `README.md` and show the live explorer tabs (BaseScan `0xb24f8f8a...410C0`, Sepolia Etherscan `0x82B42176...2615`, and HashScan `0.0.11728906`).
