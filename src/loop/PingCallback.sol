// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {AbstractCallback} from "reactive-lib/abstract-base/AbstractCallback.sol";

/// @title PingCallback
/// @notice Destination-chain receiver. Records on-chain how long the loop took, in seconds.
/// @dev Must be deployed by the same EOA that deploys the reactive contract: the base class stores
///      the deployer as the expected RVM id.
contract PingCallback is AbstractCallback {
    event Pong(uint256 indexed nonce, uint256 originSentAt, uint256 callbackAt, uint256 loopSeconds);

    constructor(address callbackProxy) payable AbstractCallback(callbackProxy) {}

    function pong(address rvmId, uint256 nonce, uint256 originSentAt) external authorizedSenderOnly rvmIdOnly(rvmId) {
        uint256 loop = block.timestamp >= originSentAt ? block.timestamp - originSentAt : 0;
        emit Pong(nonce, originSentAt, block.timestamp, loop);
    }
}
