# AegisVolatilityGuardHook (Uniswap v4)

Foundry project containing the on-chain protection layer of AegisAgent.

## What the hook does

| Callback | Behaviour |
|---|---|
| `afterInitialize` | Rejects pools that are not dynamic-fee pools; seeds the pool's tick/volatility state |
| `beforeSwap` | Applies the risk policy: lockdown, circuit breaker, toxic-swap guard, dynamic LP fee override |
| `afterSwap` | Updates rolling volatility: `vol = decay(vol, dt) + abs(tick_now - tick_prev)` and emits `VolatilityUpdated` |

**Volatility unit.** One tick is a 1 bps price move, so `vol` is the recent price movement in bps. It decays with a
10 minute half-life (`HALF_LIFE`), so a tripped breaker re-opens on its own when the market calms down.

**Policy states** (`Policy` struct, pushed by the agent from ENS text records):

- `vol <= volatilityThresholdBps`: **Calm**, charges `baseFee`.
- `volatilityThresholdBps < vol < breakerThresholdBps`: **Elevated**, fee scales linearly from `baseFee` to `maxFee`, and swaps whose `sqrtPriceLimitX96` implies more than `maxSlippageBps` of slippage are rejected (`ToxicSwap`). Routers that pass the protocol-wide min/max limit ("no slippage protection") are therefore blocked.
- `vol >= breakerThresholdBps`: **Tripped**, all swaps revert (`CircuitBreakerTripped`).
- `riskMode = Defensive` halves both thresholds. `riskMode = Lockdown` rejects every swap.

**ENS mapping** (the agent reads ENS on Sepolia, then calls `setPolicy` as the `agent` role):

| ENS text record | Hook field |
|---|---|
| `com.aegis.volatilityThreshold` | `Policy.volatilityThresholdBps` |
| `com.aegis.maxSlippageBps` | `Policy.maxSlippageBps` |
| `com.aegis.riskMode` | `Policy.riskMode` (`normal` / `defensive` / `lockdown`) |

Roles: `owner` (deployer) can rotate the agent and change policy; `agent` can only change policy.

## Setup

```bash
cd contracts
forge install Uniswap/v4-core@v4.0.0 foundry-rs/forge-std
git -C lib/v4-core describe --tags     # must print v4.0.0
```

Dependencies are pinned to `v4-core v4.0.0` (Solidity 0.8.26, EVM `cancun`). The repo has its own minimal
`BaseHook`, so `v4-periphery` is not needed.

## Test

```bash
forge test -vvv
```

24 tests: permission/address flags, dynamic-fee enforcement, volatility accumulation, linear fee curve (+ fuzz),
circuit breaker trip and recovery after decay, toxic swap rejection vs bounded swaps, lockdown / defensive modes,
access control, policy validation, decay math (+ fuzz), and CREATE2 salt mining.

## Deploy to Base Sepolia

Foundry reads `.env` from the current directory, so copy the root one in (it is git-ignored):

```bash
# from contracts/
cp ../.env .env            # PowerShell: Copy-Item ..\.env .env

# 1. deploy the hook (mines a CREATE2 salt so the address carries the right permission bits)
forge script script/DeployHook.s.sol:DeployHook --rpc-url base_sepolia --broadcast -vvvv

# 2. put the printed address in .env as HOOK_ADDRESS, then initialize a dynamic-fee pool
HOOK_ADDRESS=0x... TOKEN_A=0x... TOKEN_B=0x... \
forge script script/InitPool.s.sol:InitPool --rpc-url base_sepolia --broadcast -vvvv
```

You need Base Sepolia ETH in the deployer wallet. Confirm `POOL_MANAGER` against the official
[Uniswap v4 deployments](https://docs.uniswap.org/contracts/v4/deployments) page before broadcasting.

Broadcast records in `broadcast/` are committed as deployment proof for judges.
