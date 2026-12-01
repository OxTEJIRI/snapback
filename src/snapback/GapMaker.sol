// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {MockToken} from "./MockToken.sol";
import {SnapPool} from "./SnapPool.sol";

/// @title GapMaker
/// @notice Opens a price gap on demand by making one large trade on a pool. Anyone can call it,
///         including judges: it mints its own test tokens, so the caller only pays gas.
contract GapMaker {
    /// @notice Largest single push, as a share of the pool's reserve (20%).
    uint256 public constant MAX_SHARE_BPS = 2_000;

    SnapPool public immutable pool;
    MockToken public immutable eth;
    MockToken public immutable usd;

    event GapOpened(address indexed caller, bool indexed sellEth, uint256 amountIn, uint256 amountOut, uint256 timestamp);

    error TooLarge(uint256 amount, uint256 max);

    constructor(SnapPool _pool) {
        pool = _pool;
        eth = _pool.eth();
        usd = _pool.usd();
        eth.approve(address(_pool), type(uint256).max);
        usd.approve(address(_pool), type(uint256).max);
    }

    /// @notice Sell sETH (pushes the price down) or buy sETH with sUSD (pushes it up).
    /// @param sellEth True to sell sETH into the pool, false to sell sUSD.
    /// @param amount Input amount, at most 20% of the matching reserve.
    function open(bool sellEth, uint256 amount) external returns (uint256 out) {
        uint256 max = ((sellEth ? pool.reserveEth() : pool.reserveUsd()) * MAX_SHARE_BPS) / 10_000;
        if (amount > max) revert TooLarge(amount, max);

        (sellEth ? eth : usd).mint(address(this), amount);
        out = pool.swapExactIn(sellEth, amount, 0, address(this));
        emit GapOpened(msg.sender, sellEth, amount, out, block.timestamp);
    }
}
