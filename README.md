# 🛡️ AegisAgent

> A self-funding, trustless DeFi treasury and liquidity-protection agent, built for the **ETHGlobal Agentic Markets Hackathon (Dec 3–6, 2026)**.

AegisAgent watches pool volatility, enforces **ENS-governed** risk policy, protects liquidity with a **Uniswap v4 hook**, sells its risk analysis to other agents via **A2A + x402** on **Hedera**, anchors **ERC-8004** reputation to **Hedera Consensus Service**, and logs every decision for a public audit trail.

> **Status:** 🚧 Work in progress. Built from scratch during the hackathon window. See the [roadmap](#roadmap).

## Sponsor tracks

| Sponsor | What we use |
|---|---|
| **Hedera** | `@hiero-ledger/sdk`, Schedule Service (on-chain scheduled risk checks), HCS audit log, x402 micropayments, A2A server, ERC-8004 identity and reputation |
| **Uniswap** | v4 hook (`beforeSwap` / `afterSwap` volatility circuit-breaker and dynamic fee) plus the Uniswap Trading API for quotes and routing |
| **ENS** | `aegis-vault.eth` (Sepolia) text records `com.aegis.*` as live, on-chain governance parameters |

## Architecture

1. **Identity and trust:** ENS text records (`com.aegis.maxSlippageBps`, `com.aegis.volatilityThreshold`, `com.aegis.riskMode`, `com.aegis.oraclePriceUsd`) drive policy. ERC-8004 registers the agent identity and HCS-backed reputation.
2. **Communication and monetization:** A2A Agent Card (`/.well-known/agent.json`) plus JSON-RPC. Skills: `pool-volatility-oracle`, `guarded-swap-quote`. Queries are gated by x402 payments settled on Hedera.
3. **Protection and execution:** `AegisVolatilityGuardHook.sol` (Foundry, Uniswap v4) raises fees or blocks swaps when volatility exceeds the ENS threshold. The off-chain agent fetches quotes from the Uniswap Trading API before guarded rebalances.
4. **Command center:** Next.js dashboard with ENS/ERC-8004, Uniswap hook, x402 revenue, and HCS audit panels.

## Repository layout

```
aegis-agent/
├── contracts/   # Foundry project: Uniswap v4 volatility guard hook
├── agent/       # TypeScript: A2A server, x402, Hedera, ENS, Uniswap, AI risk brain, ERC-8004
├── web/         # Next.js + Tailwind + wagmi/viem command center
├── .env.example
├── LICENSE
└── README.md
```

## Getting started

**Prerequisites:** Node.js >= 20, [Foundry](https://book.getfoundry.sh/getting-started/installation), a Hedera testnet account, a Sepolia RPC URL.

```bash
git clone https://github.com/Harshdhall01/aegis-agent.git
cd aegis-agent
cp .env.example .env     # fill in your own testnet keys
npm install

# contracts (needs Foundry)
cd contracts
forge install Uniswap/v4-core@v4.0.0 foundry-rs/forge-std
forge test -vvv
```

See [`contracts/README.md`](./contracts/README.md) for hook design, tests and the Base Sepolia deployment steps.

## Roadmap

- [x] **Phase 1:** Monorepo scaffold, license, env template
- [x] **Phase 2:** Foundry setup, `AegisVolatilityGuardHook.sol`, tests, Base Sepolia deploy script
- [x] **Phase 3:** Agent
  - [x] 3a: ENS policy reader (Sepolia) and hook policy sync
  - [x] 3b: Hedera HCS audit log and Schedule Service
  - [x] 3c: Uniswap Trading API client and Groq risk brain
  - [x] 3d: A2A server and x402 payments
  - [x] 3e: ERC-8004 identity and reputation
- [ ] **Phase 4:** Next.js command center
- [ ] **Phase 5:** Testnet deployment, e2e verification checklist, demo

## Verifiability

No simulated or wash-traded volume. Every transaction in this project runs real testnet or API logic. Verifiable links (HashScan, block explorers) will be listed here as each phase ships.

## Security

Testnet only. Never commit `.env`. Use a throwaway deployer wallet.

## License

[MIT](./LICENSE)
