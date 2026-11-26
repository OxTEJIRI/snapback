// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title PingOrigin
/// @notice Smoke-test origin contract. Emits a Ping event that the reactive contract subscribes to.
/// @dev Used to prove the full loop (origin event -> Lasna reactive tx -> destination callback)
///      before building the real Snapback pools on top of it.
contract PingOrigin {
    uint256 public nonce;

    event Ping(address indexed sender, uint256 indexed nonce, uint256 sentAt);

    function ping() external {
        uint256 n = ++nonce;
        emit Ping(msg.sender, n, block.timestamp);
    }
}
