// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {IPayable} from "reactive-lib/interfaces/IPayable.sol";
import {AbstractCallback} from "reactive-lib/base/AbstractCallback.sol";

/// @title PingCallback
/// @notice Destination-chain receiver. Records on-chain how long the loop took, in seconds.
contract PingCallback is AbstractCallback {
    event Pong(uint256 indexed nonce, uint256 originSentAt, uint256 callbackAt, uint256 loopSeconds);

    /// @param callbackProxy Reactive callback proxy on this chain.
    /// @param reactiveSender The PingReactive contract on Lasna allowed to call back.
    constructor(address callbackProxy, address reactiveSender)
        payable
        AbstractCallback(IPayable(payable(callbackProxy)), reactiveSender)
    {}

    function pong(address sender, uint256 nonce, uint256 originSentAt)
        external
        onlyServiceProvider
        onlyCallbackSender(sender)
    {
        uint256 loop = block.timestamp >= originSentAt ? block.timestamp - originSentAt : 0;
        emit Pong(nonce, originSentAt, block.timestamp, loop);
    }
}
