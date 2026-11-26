// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IReactive} from "reactive-lib/interfaces/IReactive.sol";
import {AbstractReactive} from "reactive-lib/abstract-base/AbstractReactive.sol";

/// @title PingReactive
/// @notice Lives on Reactive Lasna. Subscribes to PingOrigin.Ping and answers with a callback
///         to PingCallback on the destination chain.
contract PingReactive is IReactive, AbstractReactive {
    // keccak256("Ping(address,uint256,uint256)")
    uint256 public constant PING_TOPIC_0 = uint256(keccak256("Ping(address,uint256,uint256)"));
    uint64 private constant GAS_LIMIT = 500_000;

    uint256 public immutable originChainId;
    uint256 public immutable destinationChainId;
    address public immutable callbackTarget;

    constructor(uint256 _originChainId, uint256 _destinationChainId, address _origin, address _callbackTarget)
        payable
    {
        originChainId = _originChainId;
        destinationChainId = _destinationChainId;
        callbackTarget = _callbackTarget;

        // Only the Reactive Network copy subscribes; the ReactVM copy just reacts.
        if (!vm) {
            service.subscribe(
                _originChainId, _origin, PING_TOPIC_0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE
            );
        }
    }

    function react(LogRecord calldata log) external vmOnly {
        uint256 pingNonce = log.topic_2;
        uint256 sentAt = abi.decode(log.data, (uint256));

        // The first argument is overwritten with the RVM id by Reactive, so address(0) is a placeholder.
        bytes memory payload = abi.encodeWithSignature("pong(address,uint256,uint256)", address(0), pingNonce, sentAt);
        emit Callback(destinationChainId, callbackTarget, GAS_LIMIT, payload);
    }
}
