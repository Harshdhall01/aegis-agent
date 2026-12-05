// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title AegisGuardEngineV2
/// @notice Dependency-free hardened enforcement engine for AegisAgent:
///         1) Direction-aware dynamic LP fee scaling (toxic-direction surcharge vs benign flow)
///         2) Transient-storage (EIP-1153) same-block sandwich / rapid-fire surge guard
///         3) Strict 5.00% (50_000) hard fee cap that NO agent or relay can exceed
///         4) riskMode cooldown + automatic 1-hour lockdown expiry backstop
///         5) EIP-712 signed policy updates closing the off-chain relay gap
contract AegisGuardEngineV2 {
    uint24 public constant HARD_MAX_FEE = 50_000;
    uint24 public constant DEFAULT_BASE_FEE = 3_000;
    uint256 public constant RISK_MODE_COOLDOWN = 60 seconds;
    uint256 public constant LOCKDOWN_MAX_DURATION = 1 hours;

    bytes32 private constant SAME_BLOCK_SWAPS_SLOT =
        keccak256("aegis.guard.v2.transient.sameBlockSwaps");

    bytes32 public constant EIP712_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");

    bytes32 public constant POLICY_UPDATE_TYPEHASH = keccak256(
        "PolicyUpdate(uint24 baseFee,uint24 maxFee,uint16 volatilityThresholdBps,uint16 breakerThresholdBps,uint16 maxSlippageBps,uint8 riskMode,uint256 nonce,uint256 deadline)"
    );

    enum RiskMode {
        Normal,
        Defensive,
        Lockdown
    }

    struct PolicyInput {
        uint24 baseFee;
        uint24 maxFee;
        uint16 volatilityThresholdBps;
        uint16 breakerThresholdBps;
        uint16 maxSlippageBps;
        uint8 riskModeUint;
        uint256 deadline;
    }

    struct GuardPolicy {
        uint24 baseFee;
        uint24 maxFee;
        uint16 volatilityThresholdBps;
        uint16 breakerThresholdBps;
        uint16 maxSlippageBps;
        RiskMode riskMode;
        uint64 lockdownExpiresAt;
        uint64 lastModeChangeAt;
    }

    address public immutable owner;
    address public policySigner;
    GuardPolicy public policy;
    uint256 public policyNonce;

    uint256 public ewmaVolatilityBps;
    int24 public lastTick;
    uint256 public lastUpdatedAt;

    event PolicyUpdated(
        uint24 baseFee,
        uint24 maxFee,
        uint16 volatilityThresholdBps,
        uint16 breakerThresholdBps,
        uint8 riskMode,
        uint256 nonce
    );
    event SwapEvaluated(
        address indexed sender,
        bool zeroForOne,
        uint256 effectiveVolatilityBps,
        uint24 appliedFee
    );

    error FeeCapExceeded(uint24 requested, uint24 hardCap);
    error BreakerTriggered(uint256 volatilityBps, uint16 breakerThresholdBps);
    error PoolLockedDown(uint64 expiresAt);
    error CooldownActive(uint256 retryAfter);
    error SignatureExpired(uint256 deadline);
    error InvalidSignatureLength(uint256 len);
    error InvalidPolicySigner(address recovered, address expected);
    error UnauthorizedCaller(address caller);

    constructor(address _owner, address _policySigner) {
        owner = _owner;
        policySigner = _policySigner;
        policy = GuardPolicy({
            baseFee: DEFAULT_BASE_FEE,
            maxFee: HARD_MAX_FEE,
            volatilityThresholdBps: 100,
            breakerThresholdBps: 400,
            maxSlippageBps: 100,
            riskMode: RiskMode.Normal,
            lockdownExpiresAt: 0,
            lastModeChangeAt: 0
        });
        lastUpdatedAt = block.timestamp;
    }

    function domainSeparator() public view returns (bytes32) {
        return keccak256(
            abi.encode(
                EIP712_DOMAIN_TYPEHASH,
                keccak256("AegisGuardEngineV2"),
                keccak256("2"),
                block.chainid,
                address(this)
            )
        );
    }

    function setPolicySigner(address newSigner) external {
        if (msg.sender != owner) revert UnauthorizedCaller(msg.sender);
        policySigner = newSigner;
    }

    function _verifyPolicySignature(PolicyInput calldata input, bytes calldata signature) internal view {
        if (signature.length != 65) revert InvalidSignatureLength(signature.length);
        bytes32 structHash = keccak256(
            abi.encode(
                POLICY_UPDATE_TYPEHASH,
                input.baseFee,
                input.maxFee,
                input.volatilityThresholdBps,
                input.breakerThresholdBps,
                input.maxSlippageBps,
                input.riskModeUint,
                policyNonce,
                input.deadline
            )
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(signature.offset)
            s := calldataload(add(signature.offset, 32))
            v := byte(0, calldataload(add(signature.offset, 64)))
        }
        address recovered = ecrecover(digest, v, r, s);
        if (recovered == address(0) || (recovered != policySigner && recovered != owner)) {
            revert InvalidPolicySigner(recovered, policySigner);
        }
    }

    function setPolicySigned(PolicyInput calldata input, bytes calldata signature) external {
        if (block.timestamp > input.deadline) revert SignatureExpired(input.deadline);
        if (input.maxFee > HARD_MAX_FEE) revert FeeCapExceeded(input.maxFee, HARD_MAX_FEE);
        if (input.baseFee > input.maxFee) revert FeeCapExceeded(input.baseFee, input.maxFee);

        _verifyPolicySignature(input, signature);

        RiskMode nextMode = RiskMode(input.riskModeUint);
        if (nextMode != policy.riskMode && policy.lastModeChangeAt != 0) {
            uint256 elapsed = block.timestamp - policy.lastModeChangeAt;
            if (elapsed < RISK_MODE_COOLDOWN) {
                revert CooldownActive(RISK_MODE_COOLDOWN - elapsed);
            }
        }

        policyNonce++;
        policy.baseFee = input.baseFee;
        policy.maxFee = input.maxFee;
        policy.volatilityThresholdBps = input.volatilityThresholdBps;
        policy.breakerThresholdBps = input.breakerThresholdBps;
        policy.maxSlippageBps = input.maxSlippageBps;
        policy.riskMode = nextMode;
        policy.lockdownExpiresAt = nextMode == RiskMode.Lockdown
            ? uint64(block.timestamp + LOCKDOWN_MAX_DURATION)
            : 0;
        policy.lastModeChangeAt = uint64(block.timestamp);

        emit PolicyUpdated(
            input.baseFee,
            input.maxFee,
            input.volatilityThresholdBps,
            input.breakerThresholdBps,
            input.riskModeUint,
            policyNonce
        );
    }

    function evaluateBeforeSwap(
        int24 currentTick,
        bool zeroForOne,
        bool pushesTowardToxicDrift
    ) external returns (uint24 appliedFee) {
        GuardPolicy memory p = policy;

        if (p.riskMode == RiskMode.Lockdown) {
            if (block.timestamp < p.lockdownExpiresAt) {
                revert PoolLockedDown(p.lockdownExpiresAt);
            }
            p.riskMode = RiskMode.Defensive;
            policy.riskMode = RiskMode.Defensive;
            policy.lockdownExpiresAt = 0;
        }

        int24 delta = currentTick - lastTick;
        uint256 absDeltaBps = uint256(uint24(delta < 0 ? -delta : delta));
        uint256 dt = block.timestamp - lastUpdatedAt;
        uint256 decayed = dt >= 600 ? 0 : (ewmaVolatilityBps * (600 - dt)) / 600;
        uint256 nextVol = (decayed * 7 + absDeltaBps * 3) / 10;
        ewmaVolatilityBps = nextVol;
        lastTick = currentTick;
        lastUpdatedAt = block.timestamp;

        uint256 sameBlockCount;
        bytes32 slot = SAME_BLOCK_SWAPS_SLOT;
        assembly {
            sameBlockCount := tload(slot)
            sameBlockCount := add(sameBlockCount, 1)
            tstore(slot, sameBlockCount)
        }

        if (nextVol > p.breakerThresholdBps) {
            revert BreakerTriggered(nextVol, p.breakerThresholdBps);
        }

        uint256 fee = p.baseFee;
        if (p.riskMode == RiskMode.Defensive) {
            fee += 7_000;
        }

        if (nextVol > p.volatilityThresholdBps) {
            uint256 excess = nextVol - p.volatilityThresholdBps;
            uint256 span = p.breakerThresholdBps > p.volatilityThresholdBps
                ? (p.breakerThresholdBps - p.volatilityThresholdBps)
                : 1;
            uint256 surge = ((uint256(p.maxFee) - fee) * excess) / span;
            if (!pushesTowardToxicDrift) {
                surge = surge / 4;
            }
            fee += surge;
        }

        if (sameBlockCount > 1) {
            fee += (sameBlockCount - 1) * 15_000;
        }

        if (fee > p.maxFee) fee = p.maxFee;
        if (fee > HARD_MAX_FEE) fee = HARD_MAX_FEE;

        appliedFee = uint24(fee);
        emit SwapEvaluated(msg.sender, zeroForOne, nextVol, appliedFee);
    }
}
