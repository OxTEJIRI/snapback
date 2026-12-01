// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ISystemContract} from "reactive-lib/interfaces/ISystemContract.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";
import {AbstractReactive} from "reactive-lib/base/AbstractReactive.sol";

/// @title SnapbackBrain
/// @notice Reactive contract on Lasna. Watches the sETH/sUSD pool on two chains, and when their prices
///         drift apart by more than fees plus a margin, sends two callbacks: buy sETH where it is cheap,
///         sell sETH where it is expensive. No bot, no server.
/// @dev Deploy order: pools (unseeded) -> brain -> executors (need brain address) -> setExecutors ->
///      seed pools. Seeding emits Sync, which is how the brain learns the starting reserves.
contract SnapbackBrain is AbstractReactive {
    uint256 public constant SYNC_TOPIC_0 = uint256(keccak256("Sync(uint256,uint256,uint256)"));
    uint256 private constant BPS = 10_000;
    uint256 private constant POOL_FEE_BPS = 30;

    struct Venue {
        uint256 chainId;
        address pool;
        address executor;
        uint256 reserveEth;
        uint256 reserveUsd;
        uint256 updatedAt; // origin-chain timestamp of the last Sync
    }

    address public immutable owner;
    Venue[2] public venues;

    // Tunable risk and trigger parameters.
    uint256 public thresholdBps = 80; // fire when the gap is at least 0.80%
    uint256 public cooldownSeconds = 8; // one run per gap; our own legs re-sync the pools
    uint256 public maxEthPerRun = 10 ether; // exposure cap per run
    uint256 public slippageBps = 50; // 0.5% tolerance on each leg
    uint256 public sizeFactorBps = 9_000; // trade 90% of the ideal size to leave room for fees
    uint64 public callbackGasLimit = 400_000;

    uint256 public lastFireAt;
    uint256 public runId;

    event VenueUpdated(uint8 indexed venue, uint256 reserveEth, uint256 reserveUsd, uint256 originTimestamp);
    event GapDetected(
        uint256 indexed runId,
        uint8 indexed cheapVenue,
        uint256 gapBps,
        uint256 ethAmount,
        uint256 usdIn,
        uint256 expectedUsdOut,
        uint256 gapAt,
        uint256 detectedAt
    );
    event ParamsUpdated(uint256 thresholdBps, uint256 cooldownSeconds, uint256 maxEthPerRun, uint256 slippageBps);

    error NotOwner();
    error BadParams();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(uint256 chainA, address poolA, uint256 chainB, address poolB) payable {
        owner = msg.sender;
        venues[0].chainId = chainA;
        venues[0].pool = poolA;
        venues[1].chainId = chainB;
        venues[1].pool = poolB;

        SYSTEM.subscribe(chainA, poolA, SYNC_TOPIC_0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(chainB, poolB, SYNC_TOPIC_0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    // ---------------------------------------------------------------- admin

    function setExecutors(address executorA, address executorB) external onlyOwner {
        venues[0].executor = executorA;
        venues[1].executor = executorB;
    }

    function setParams(uint256 _thresholdBps, uint256 _cooldownSeconds, uint256 _maxEthPerRun, uint256 _slippageBps)
        external
        onlyOwner
    {
        if (_thresholdBps <= 2 * POOL_FEE_BPS || _slippageBps > 500 || _maxEthPerRun == 0) revert BadParams();
        thresholdBps = _thresholdBps;
        cooldownSeconds = _cooldownSeconds;
        maxEthPerRun = _maxEthPerRun;
        slippageBps = _slippageBps;
        emit ParamsUpdated(_thresholdBps, _cooldownSeconds, _maxEthPerRun, _slippageBps);
    }

    /// @notice Settle debt to the system contract from this contract's balance.
    function coverDebt() external {
        _coverDebt();
    }

    // ---------------------------------------------------------------- reactive entry point

    /// @inheritdoc IReactive
    function react(LogRecord calldata log_) external onlySystem {
        // Sync has no indexed parameters, so it is a LOG1. Anything else falls through (reverting is billed).
        if (log_.topic0 != SYNC_TOPIC_0 || log_.opCode != 1) return;

        uint8 v;
        if (log_.chainId == venues[0].chainId && log_.contractAddress == venues[0].pool) v = 0;
        else if (log_.chainId == venues[1].chainId && log_.contractAddress == venues[1].pool) v = 1;
        else return;

        (uint256 rEth, uint256 rUsd, uint256 ts) = abi.decode(log_.data, (uint256, uint256, uint256));
        Venue storage venue = venues[v];
        venue.reserveEth = rEth;
        venue.reserveUsd = rUsd;
        venue.updatedAt = ts;
        emit VenueUpdated(v, rEth, rUsd, ts);

        _maybeArbitrage(ts);
    }

    // ---------------------------------------------------------------- strategy

    /// @notice Current gap between the two venues in basis points, and which one is cheaper.
    function currentGap() public view returns (uint256 gapBps, uint8 cheap) {
        Venue storage a = venues[0];
        Venue storage b = venues[1];
        if (a.reserveEth == 0 || b.reserveEth == 0) return (0, 0);
        // Compare prices usd/eth by cross-multiplying to stay in integers.
        uint256 pa = a.reserveUsd * b.reserveEth;
        uint256 pb = b.reserveUsd * a.reserveEth;
        (uint256 lo, uint256 hi) = pa < pb ? (pa, pb) : (pb, pa);
        cheap = pa < pb ? 0 : 1;
        gapBps = ((hi - lo) * BPS) / lo;
    }

    /// @notice The trade a run would make right now, or zeros if none is worth making.
    function quote()
        public
        view
        returns (uint8 cheap, uint256 gapBps, uint256 ethAmount, uint256 usdIn, uint256 expectedUsdOut)
    {
        (gapBps, cheap) = currentGap();
        if (gapBps < thresholdBps) return (cheap, gapBps, 0, 0, 0);

        Venue storage c = venues[cheap];
        Venue storage e = venues[1 - cheap];

        // sETH amount that equalises the two prices, ignoring fees:
        //   dx = (sqrt(kE) * xC - sqrt(kC) * xE) / (sqrt(kC) + sqrt(kE))
        uint256 sC = _sqrt(c.reserveEth * c.reserveUsd);
        uint256 sE = _sqrt(e.reserveEth * e.reserveUsd);
        uint256 num = sE * c.reserveEth;
        uint256 sub = sC * e.reserveEth;
        if (num <= sub) return (cheap, gapBps, 0, 0, 0);
        ethAmount = (((num - sub) / (sC + sE)) * sizeFactorBps) / BPS;
        if (ethAmount > maxEthPerRun) ethAmount = maxEthPerRun;
        if (ethAmount == 0 || ethAmount >= c.reserveEth) return (cheap, gapBps, 0, 0, 0);

        // sUSD needed to buy ethAmount out of the cheap pool (exact-out, with fee), rounded up.
        usdIn = (c.reserveUsd * ethAmount * BPS) / ((c.reserveEth - ethAmount) * (BPS - POOL_FEE_BPS)) + 1;
        // sUSD received for selling ethAmount into the expensive pool (exact-in, with fee).
        uint256 inWithFee = ethAmount * (BPS - POOL_FEE_BPS);
        expectedUsdOut = (inWithFee * e.reserveUsd) / (e.reserveEth * BPS + inWithFee);

        if (expectedUsdOut <= usdIn) return (cheap, gapBps, 0, 0, 0);
    }

    function _maybeArbitrage(uint256 gapAt) internal {
        if (venues[0].executor == address(0) || venues[1].executor == address(0)) return;
        if (block.timestamp < lastFireAt + cooldownSeconds) return;

        (uint8 cheap, uint256 gapBps, uint256 ethAmount, uint256 usdIn, uint256 expectedUsdOut) = quote();
        if (ethAmount == 0) return;

        lastFireAt = block.timestamp;
        uint256 id = ++runId;

        // Leg 1: buy sETH on the cheap venue. The +1 rounding means the pool returns >= ethAmount.
        _requestLeg(venues[cheap], id, true, usdIn, (ethAmount * (BPS - slippageBps)) / BPS, gapAt);
        // Leg 2: sell the same sETH on the expensive venue from pre-funded inventory.
        _requestLeg(venues[1 - cheap], id, false, ethAmount, (expectedUsdOut * (BPS - slippageBps)) / BPS, gapAt);

        emit GapDetected(id, cheap, gapBps, ethAmount, usdIn, expectedUsdOut, gapAt, block.timestamp);
    }

    function _requestLeg(Venue storage venue, uint256 id, bool buyEth, uint256 amountIn, uint256 minOut, uint256 gapAt)
        internal
    {
        // First argument is a placeholder that Reactive overwrites with this contract's address.
        bytes memory payload = abi.encodeWithSignature(
            "executeLeg(address,uint256,bool,uint256,uint256,uint256)",
            address(0),
            id,
            buyEth,
            amountIn,
            minOut,
            gapAt
        );
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: venue.chainId,
                recipient: venue.executor,
                gasLimit: callbackGasLimit,
                payload: payload
            })
        );
    }

    function _sqrt(uint256 y) internal pure returns (uint256 z) {
        if (y > 3) {
            z = y;
            uint256 x = y / 2 + 1;
            while (x < z) {
                z = x;
                x = (y / x + x) / 2;
            }
        } else if (y != 0) {
            z = 1;
        }
    }
}
