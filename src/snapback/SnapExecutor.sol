// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {IPayable} from "reactive-lib/interfaces/IPayable.sol";
import {AbstractCallback} from "reactive-lib/base/AbstractCallback.sol";
import {MockToken} from "./MockToken.sol";
import {SnapPool} from "./SnapPool.sol";

/// @title SnapExecutor
/// @notice Holds trading inventory on one chain and executes one leg of a Snapback arbitrage when the
///         Snapback brain on Reactive Lasna calls back through the Reactive callback proxy.
/// @dev Never reverts on a bad trade: it re-quotes at execution time and skips the leg if the price has
///      moved past the brain's limit, since a reverted callback is still billed.
contract SnapExecutor is AbstractCallback {
    SnapPool public immutable pool;
    MockToken public immutable eth;
    MockToken public immutable usd;
    address public immutable owner;

    event LegExecuted(
        uint256 indexed runId, bool indexed buyEth, uint256 amountIn, uint256 amountOut, uint256 gapAt, uint256 executedAt
    );
    event LegSkipped(
        uint256 indexed runId, bool indexed buyEth, uint256 amountIn, uint256 minOut, uint256 quotedOut, uint8 reason
    );

    uint8 public constant SKIP_PRICE_MOVED = 1;
    uint8 public constant SKIP_NO_INVENTORY = 2;
    uint8 public constant SKIP_SWAP_FAILED = 3;

    error NotOwner();

    /// @param callbackProxy Reactive callback proxy on this chain.
    /// @param brain The SnapbackBrain reactive contract on Lasna.
    /// @param _pool The local SnapPool.
    constructor(address callbackProxy, address brain, SnapPool _pool)
        payable
        AbstractCallback(IPayable(payable(callbackProxy)), brain)
    {
        pool = _pool;
        eth = _pool.eth();
        usd = _pool.usd();
        owner = msg.sender;
        eth.approve(address(_pool), type(uint256).max);
        usd.approve(address(_pool), type(uint256).max);
    }

    /// @notice One arbitrage leg, requested by the brain.
    /// @param sender Overwritten by Reactive with the requesting reactive contract's address.
    /// @param runId Brain's run counter, ties the two legs together.
    /// @param buyEth True: spend sUSD to buy sETH. False: sell sETH for sUSD.
    /// @param amountIn Exact input amount.
    /// @param minOut Least acceptable output.
    /// @param gapAt Origin-chain timestamp of the price update that opened the gap.
    function executeLeg(address sender, uint256 runId, bool buyEth, uint256 amountIn, uint256 minOut, uint256 gapAt)
        external
        onlyServiceProvider
        onlyCallbackSender(sender)
    {
        bool ethIn = !buyEth;
        uint256 quoted = pool.getAmountOut(amountIn, ethIn);

        if ((ethIn ? eth : usd).balanceOf(address(this)) < amountIn) {
            emit LegSkipped(runId, buyEth, amountIn, minOut, quoted, SKIP_NO_INVENTORY);
            return;
        }
        if (quoted < minOut) {
            emit LegSkipped(runId, buyEth, amountIn, minOut, quoted, SKIP_PRICE_MOVED);
            return;
        }

        try pool.swapExactIn(ethIn, amountIn, minOut, address(this)) returns (uint256 out) {
            emit LegExecuted(runId, buyEth, amountIn, out, gapAt, block.timestamp);
        } catch {
            emit LegSkipped(runId, buyEth, amountIn, minOut, quoted, SKIP_SWAP_FAILED);
        }
    }

    /// @notice Settle any debt to the callback proxy from this contract's native balance.
    function coverDebt() external {
        _coverDebt();
    }

    /// @notice Owner can move inventory, e.g. to rebalance between chains for a demo.
    function withdraw(MockToken token, address to, uint256 amount) external {
        if (msg.sender != owner) revert NotOwner();
        token.transfer(to, amount);
    }
}
