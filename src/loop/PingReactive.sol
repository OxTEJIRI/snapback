// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ISystemContract} from "reactive-lib/interfaces/ISystemContract.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";
import {AbstractReactive} from "reactive-lib/base/AbstractReactive.sol";

/// @title PingReactive
/// @notice Lives on Reactive Lasna (Omni). Subscribes to PingOrigin.Ping and answers with a callback
///         to PingCallback on the destination chain.
/// @dev Deploy order on Omni: this contract first, then PingCallback (which needs this address),
///      then call setCallbackTarget() with the PingCallback address.
contract PingReactive is AbstractReactive {
    uint256 public constant PING_TOPIC_0 = uint256(keccak256("Ping(address,uint256,uint256)"));
    uint64 private constant CALLBACK_GAS_LIMIT = 300_000; // docs: requests under 100k are ignored

    address public immutable owner;
    uint256 public immutable originChainId;
    address public immutable origin;
    uint256 public immutable destinationChainId;
    address public callbackTarget;

    error NotOwner();

    constructor(uint256 _originChainId, address _origin, uint256 _destinationChainId) payable {
        owner = msg.sender;
        originChainId = _originChainId;
        origin = _origin;
        destinationChainId = _destinationChainId;

        SYSTEM.subscribe(_originChainId, _origin, PING_TOPIC_0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function setCallbackTarget(address _target) external {
        if (msg.sender != owner) revert NotOwner();
        callbackTarget = _target;
    }

    /// @notice Lets anyone settle this contract's debt from its own balance.
    function coverDebt() external {
        _coverDebt();
    }

    /// @inheritdoc IReactive
    function react(LogRecord calldata log_) external onlySystem {
        // Non-matching logs fall through; reverting would still be billed.
        if (log_.topic0 != PING_TOPIC_0 || log_.opCode != 3 || callbackTarget == address(0)) return;

        uint256 pingNonce = log_.topic2;
        uint256 sentAt = abi.decode(log_.data, (uint256));

        // First argument is overwritten by Reactive with this contract's address.
        bytes memory payload =
            abi.encodeWithSignature("pong(address,uint256,uint256)", address(0), pingNonce, sentAt);

        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: destinationChainId,
                recipient: callbackTarget,
                gasLimit: CALLBACK_GAS_LIMIT,
                payload: payload
            })
        );
    }
}
