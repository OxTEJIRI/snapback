// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {MockToken} from "./MockToken.sol";

/// @title SnapPool
/// @notice Constant-product (x * y = k) pool for sETH / sUSD with a 0.3% fee, in the style of Uniswap V2.
/// @dev Emits `Sync` after every reserve change, with the block timestamp. The Snapback reactive
///      contract on Lasna subscribes to this event on both chains.
contract SnapPool {
    uint256 public constant FEE_BPS = 30; // 0.30%
    uint256 private constant BPS = 10_000;

    MockToken public immutable eth; // sETH
    MockToken public immutable usd; // sUSD
    address public immutable owner;

    uint256 public reserveEth;
    uint256 public reserveUsd;

    /// @notice Reserves after a change, and when it happened on this chain.
    event Sync(uint256 reserveEth, uint256 reserveUsd, uint256 timestamp);
    event Swap(address indexed trader, bool indexed ethIn, uint256 amountIn, uint256 amountOut);

    error NotOwner();
    error ZeroAmount();
    error Slippage(uint256 amountOut, uint256 minOut);
    error AlreadySeeded();

    constructor(MockToken _eth, MockToken _usd) {
        eth = _eth;
        usd = _usd;
        owner = msg.sender;
    }

    /// @notice One-time liquidity seed by the owner. Tokens must be approved first.
    function seed(uint256 ethAmount, uint256 usdAmount) external {
        if (msg.sender != owner) revert NotOwner();
        if (reserveEth != 0 || reserveUsd != 0) revert AlreadySeeded();
        eth.transferFrom(msg.sender, address(this), ethAmount);
        usd.transferFrom(msg.sender, address(this), usdAmount);
        reserveEth = ethAmount;
        reserveUsd = usdAmount;
        emit Sync(reserveEth, reserveUsd, block.timestamp);
    }

    /// @notice Output for an exact input, after the fee.
    function getAmountOut(uint256 amountIn, bool ethIn) public view returns (uint256) {
        (uint256 rIn, uint256 rOut) = ethIn ? (reserveEth, reserveUsd) : (reserveUsd, reserveEth);
        uint256 inWithFee = amountIn * (BPS - FEE_BPS);
        return (inWithFee * rOut) / (rIn * BPS + inWithFee);
    }

    /// @notice Price of 1 sETH in sUSD, scaled by 1e18.
    function price() external view returns (uint256) {
        return (reserveUsd * 1e18) / reserveEth;
    }

    /// @notice Swap an exact input. Pulls `amountIn` from the caller, sends output to `to`.
    function swapExactIn(bool ethIn, uint256 amountIn, uint256 minOut, address to) external returns (uint256 out) {
        if (amountIn == 0) revert ZeroAmount();
        out = getAmountOut(amountIn, ethIn);
        if (out < minOut) revert Slippage(out, minOut);

        if (ethIn) {
            eth.transferFrom(msg.sender, address(this), amountIn);
            usd.transfer(to, out);
            reserveEth += amountIn;
            reserveUsd -= out;
        } else {
            usd.transferFrom(msg.sender, address(this), amountIn);
            eth.transfer(to, out);
            reserveUsd += amountIn;
            reserveEth -= out;
        }

        emit Swap(msg.sender, ethIn, amountIn, out);
        emit Sync(reserveEth, reserveUsd, block.timestamp);
    }
}
