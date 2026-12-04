# AegisAgent: agent service

TypeScript service. Phase 3a (this commit) covers the ENS-governed policy loop:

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
| `com.aegis.oraclePriceUsd` | `0.01` | Price the x402 risk oracle charges per query (used from Phase 3d) |

## Commands

Needs `SEPOLIA_RPC_URL`, `HOOK_ADDRESS` and a signer key in the root `.env`.

```bash
npm test --workspace agent                # unit tests
npm run read-policy --workspace agent     # dry run: ENS vs on-chain, no transaction
npm run sync-policy --workspace agent     # push ENS policy to the hook if it changed
```
