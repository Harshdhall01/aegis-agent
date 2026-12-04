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
  registrations?: Array<{
    agentId: string;
    agentRegistry: string;
  }>;
  provider: {
    organization: string;
    url: string;
  };
  capabilities: {
    streaming: boolean;
    pushNotifications: boolean;
    stateTransitionHistory: boolean;
    x402Payments: boolean;
    erc8004Reputation: boolean;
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
  erc8004AgentId?: string;
  erc8004IdentityRegistry?: string;
}): AgentCard {
  const cleanUrl = opts.baseUrl.replace(/\/+$/, "");
  const registrations =
    opts.erc8004AgentId && opts.erc8004IdentityRegistry
      ? [
          {
            agentId: opts.erc8004AgentId,
            agentRegistry: `eip155:84532:${opts.erc8004IdentityRegistry}`,
          },
        ]
      : undefined;

  return {
    name: "AegisAgent",
    description:
      "Autonomous DeFi Risk & Liquidity Guardrail Agent. Reads live governance policy from ENS, monitors Uniswap v4 hook volatility on Base Sepolia, evaluates execution risk with Groq LLM, sells x402-gated risk intelligence audited on Hedera HCS, and anchors ERC-8004 reputation to HCS consensus logs.",
    version: "0.1.0",
    url: `${cleanUrl}/a2a`,
    ensName: opts.ensName,
    ...(registrations ? { registrations } : {}),
    provider: {
      organization: "AegisAgent (ETHGlobal Agentic Markets 2026)",
      url: cleanUrl,
    },
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: true,
      x402Payments: true,
      erc8004Reputation: true,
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
        tags: ["defi", "uniswap-v4", "volatility", "risk-oracle", "hedera", "ens", "erc-8004"],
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
