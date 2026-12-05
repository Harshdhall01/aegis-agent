# Builder Feedback: Uniswap Trading API & Uniswap v4 Hooks

Engineering notes and friction points encountered while building **AegisAgent** (`AegisVolatilityGuardHook` on Base Sepolia + Uniswap Trading API quote integration).

---

## 1. Uniswap Trading API (`api.uniswap.org`)

### What Worked Well
* **Clean Quote & Routing Payload:** Once authenticated, `/v2/quote` returns structured route hops, gas estimates, and price impact fields that map cleanly into an autonomous agent's pre-trade risk evaluation loop.

### Concrete Friction & Improvement Suggestions
1. **API Key Provisioning & Rate-Limit Friction for Hackathon / CI Environments:**
   * Running automated integration tests (`npm test`) and public demo sandboxes requires an explicit API key with strict rate limits, causing cold-start CI runs or judge previews without local secrets to fail unless a deterministic fallback is engineered.
   * *Suggestion:* Provide a dedicated unauthenticated or instant-issue sandbox key tier for Base Sepolia / Ethereum Sepolia testnets so open-source repos and hackathon evaluators can run reproducible quote checks out of the box.
2. **Hook-Aware Dynamic Fee Preview in Testnet Quoting:**
   * When quoting pools attached to custom `beforeSwap` dynamic-fee hooks (such as our `AegisVolatilityGuardHook` on Base Sepolia, where LP fees scale from `0.30%` to `5.00%` or revert above `400 bps` volatility), standard off-chain quote endpoints do not consistently surface custom hook revert reasons or dynamic `lpFeeOverride` deltas prior to simulation.
   * *Suggestion:* Include a structured `hookSimulation` field in `/v2/quote` responses exposing `effectiveDynamicFeeBps` and decoded custom hook revert selectors when `beforeSwap` blocks a toxic swap.
3. **Permit2 / Token Approval Boilerplate for Agentic Callers:**
   * Autonomous agents executing programmatic swaps via the Trading API must orchestrate a two-step Permit2 signature + approval flow even for small testnet demonstrations.
   * *Suggestion:* Expose a single-call `simulateSwap` / `dryRun` flag on `/v2/quote` that validates hook `beforeSwap` constraints without requiring Permit2 state setup.

---

## 2. Uniswap v4 Core & Periphery (`v4-core` / `v4-periphery`)

### What Worked Well
* **`BaseHook` Permission Bitmask & `LPFeeLibrary.OVERRIDE_FEE_FLAG`:** Encoding hook permissions in the deployed contract address (`0xb24f8f8a27f8981d4d7cd021707110170c0410C0` on Base Sepolia) and returning `lpFee | LPFeeLibrary.OVERRIDE_FEE_FLAG` from `beforeSwap` provides deterministic, gas-efficient on-chain enforcement (`~28.4k` gas overhead) that cannot be bypassed by off-chain relays.
* **Foundry `PoolSwapTest` & `Deployers`:** Local unit and fuzz testing in Foundry made it straightforward to test tick-delta EWMA accumulation and circuit-breaker reverts across arbitrary swap sizes.

### Concrete Friction & Improvement Suggestions
1. **CREATE2 Hook Address Mining Overhead:**
   * Mining a salt whose leading/trailing bits match `Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG` requires an external salt-miner script before `forge script` broadcast, and any constructor argument change invalidates the mined salt.
   * *Suggestion:* Bundle an official `HookMiner.sol` helper directly inside `v4-periphery/src/utils/` (rather than requiring developers to copy-paste community snippets) so deployment scripts work deterministically out of the box.
2. **Testnet `PoolManager` & `StateView` Address Discoverability:**
   * Base Sepolia deployment addresses for `PoolManager` (`0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408`), `PositionManager`, and `StateView` are scattered across docs and GitHub issues rather than exposed via a canonical versioned JSON manifest.
   * *Suggestion:* Publish a machine-readable `@uniswap/v4-deployments` package or JSON endpoint keyed by `chainId` (`84532`, `11155111`, etc.).
