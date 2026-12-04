export interface AgentSkill {
  id: string;
  name: string;
  description: string;
  tags: string[];
  examples: string[];
  pricing: {
    protocol: "x402";
    network: "hedera-testnet";
    asset: "HBAR";
    usdPriceSource: "ens:com.aegis.oraclePriceUsd";
    fallbackUsdPrice: string;
  };
}

export interface AgentCard {
  name: string;
  description: string;
  version: string;
  url: string;
  ensName: string;
  provider: {
    organization: string;
    url: string;
  };
  capabilities: {
    streaming: boolean;
    pushNotifications: boolean;
    stateTransitionHistory: boolean;
    x402Payments: boolean;
  };
  authentication: {
    schemes: string[];
  };
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: AgentSkill[];
}

export function buildAgentCard(opts: {
  baseUrl: string;
  ensName: string;
  oraclePriceUsd: string;
  hookAddress: string;
  hederaAccountId?: string;
}): AgentCard {
  const cleanUrl = opts.baseUrl.replace(/\/+$/, "");
  return {
    name: "AegisAgent",
    description:
      "Autonomous DeFi Risk & Liquidity Guardrail Agent. Reads live governance policy from ENS, monitors Uniswap v4 hook volatility on Base Sepolia, evaluates execution risk with Groq LLM, and sells x402-gated risk intelligence audited on Hedera HCS.",
    version: "0.1.0",
    url: `${cleanUrl}/a2a`,
    ensName: opts.ensName,
    provider: {
      organization: "AegisAgent (ETHGlobal Agentic Markets 2026)",
      url: cleanUrl,
    },
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: true,
      x402Payments: true,
    },
    authentication: {
      schemes: ["x402-hedera-hbar"],
    },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: [
      {
        id: "pool-volatility-oracle",
        name: "Pool Volatility & Risk Oracle",
        description: `Evaluates Base Sepolia Uniswap v4 hook (${opts.hookAddress}) volatility against live ENS (${opts.ensName}) policy guardrails using Groq AI, returning an EIP-191 signed risk assessment logged on Hedera HCS.`,
        tags: ["defi", "uniswap-v4", "volatility", "risk-oracle", "hedera", "ens"],
        examples: [
          "Assess current pool volatility and recommend risk mode",
          "Evaluate swap safety for 0.01 ETH to USDC under current ENS guardrails",
        ],
        pricing: {
          protocol: "x402",
          network: "hedera-testnet",
          asset: "HBAR",
          usdPriceSource: "ens:com.aegis.oraclePriceUsd",
          fallbackUsdPrice: opts.oraclePriceUsd,
        },
      },
      {
        id: "guarded-swap-quote",
        name: "ENS-Guarded Uniswap Swap Quote",
        description:
          "Enforces live ENS riskMode and maxSlippageBps guardrails before fetching a Uniswap swap quote and AI execution verdict.",
        tags: ["uniswap", "swap-quote", "slippage-guard", "a2a", "x402"],
        examples: [
          "Get guarded quote for 10000000000000000 wei ETH -> USDC",
        ],
        pricing: {
          protocol: "x402",
          network: "hedera-testnet",
          asset: "HBAR",
          usdPriceSource: "ens:com.aegis.oraclePriceUsd",
          fallbackUsdPrice: opts.oraclePriceUsd,
        },
      },
    ],
  };
}
