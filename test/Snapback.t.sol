// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Test, Vm} from "forge-std/Test.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";
import {ISystemContract} from "reactive-lib/interfaces/ISystemContract.sol";
import {AbstractPayer} from "reactive-lib/base/AbstractPayer.sol";
import {AbstractCallback} from "reactive-lib/base/AbstractCallback.sol";
import {MockToken} from "../src/snapback/MockToken.sol";
import {SnapPool} from "../src/snapback/SnapPool.sol";
import {GapMaker} from "../src/snapback/GapMaker.sol";
import {SnapExecutor} from "../src/snapback/SnapExecutor.sol";
import {SnapbackBrain} from "../src/snapback/SnapbackBrain.sol";

/// @dev Stand-in for the Reactive system contract at 0x8888...8888. Records callback requests.
contract MockSystem {
    struct Cb {
        uint256 chainId;
        address recipient;
        uint64 gasLimit;
        bytes payload;
    }

    Cb[] internal cbs;
    uint256 public subscriptions;

    function subscribe(uint256, address, uint256, uint256, uint256, uint256) external {
        subscriptions++;
    }

    function unsubscribe(uint256, address, uint256, uint256, uint256, uint256) external {}

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 memory c) external {
        cbs.push(Cb(c.chainId, c.recipient, c.gasLimit, c.payload));
    }

    function requestCallback(ISystemContract.CallbackVersion, bytes memory) external {}

    function debt(address) external pure returns (uint256) {
        return 0;
    }

    function count() external view returns (uint256) {
        return cbs.length;
    }

    function get(uint256 i) external view returns (Cb memory) {
        return cbs[i];
    }

    receive() external payable {}
}

contract SnapbackTest is Test {
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    address constant PROXY = address(0xC0FFEE);
    uint256 constant SEED_ETH = 100 ether;
    uint256 constant SEED_USD = 300_000 ether;

    MockToken eth;
    MockToken usd;
    SnapPool poolA;
    SnapPool poolB;
    GapMaker makerA;
    SnapExecutor execA;
    SnapExecutor execB;
    SnapbackBrain brain;
    MockSystem sys;

    function setUp() public {
        vm.warp(1_800_000_000);
        eth = new MockToken("Snap ETH", "sETH");
        usd = new MockToken("Snap USD", "sUSD");
        poolA = new SnapPool(eth, usd);
        poolB = new SnapPool(eth, usd);

        vm.etch(SYSTEM, address(new MockSystem()).code);
        sys = MockSystem(payable(SYSTEM));

        // Both venues live on the local chain in tests; the brain tells them apart by address.
        brain = new SnapbackBrain(block.chainid, address(poolA), block.chainid, address(poolB));
        execA = new SnapExecutor(PROXY, address(brain), poolA);
        execB = new SnapExecutor(PROXY, address(brain), poolB);
        brain.setExecutors(address(execA), address(execB));
        makerA = new GapMaker(poolA);

        _fund(address(execA));
        _fund(address(execB));

        vm.recordLogs();
        _seed(poolA);
        _seed(poolB);
        _feedSyncs();
    }

    // ------------------------------------------------------------------ helpers

    function _seed(SnapPool p) internal {
        eth.mint(address(this), SEED_ETH);
        usd.mint(address(this), SEED_USD);
        eth.approve(address(p), SEED_ETH);
        usd.approve(address(p), SEED_USD);
        p.seed(SEED_ETH, SEED_USD);
    }

    function _fund(address who) internal {
        eth.mint(who, 50 ether);
        usd.mint(who, 150_000 ether);
    }

    /// @dev Turn recorded pool Sync logs into LogRecords and hand them to the brain as the system would.
    function _feedSyncs() internal {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].topics.length == 0 || uint256(logs[i].topics[0]) != brain.SYNC_TOPIC_0()) continue;
            IReactive.LogRecord memory rec = IReactive.LogRecord({
                chainId: block.chainid,
                contractAddress: logs[i].emitter,
                topic0: uint256(logs[i].topics[0]),
                topic1: 0,
                topic2: 0,
                topic3: 0,
                data: logs[i].data,
                blockNumber: block.number,
                opCode: logs[i].topics.length,
                blockHash: 0,
                txHash: 0,
                logIndex: i
            });
            vm.prank(SYSTEM);
            brain.react(rec);
        }
    }

    /// @dev Deliver callback `i` as the proxy would: first argument replaced by the requesting contract.
    function _deliver(uint256 i) internal {
        MockSystem.Cb memory cb = sys.get(i);
        bytes memory payload = cb.payload;
        address sender = address(brain);
        assembly {
            mstore(add(payload, 36), sender)
        }
        vm.prank(PROXY);
        (bool ok,) = cb.recipient.call{gas: cb.gasLimit}(payload);
        assertTrue(ok, "callback reverted");
    }

    /// @dev Combined inventory of both executors. Arbitrage profit = sETH unchanged or up, sUSD up.
    function _inventory() internal view returns (uint256 ethBal, uint256 usdBal) {
        ethBal = eth.balanceOf(address(execA)) + eth.balanceOf(address(execB));
        usdBal = usd.balanceOf(address(execA)) + usd.balanceOf(address(execB));
    }

    // ------------------------------------------------------------------ tests

    function test_subscribesToBothPools() public view {
        assertEq(sys.subscriptions(), 2);
        (,,, uint256 rEthA,,) = brain.venues(0);
        (,,, uint256 rEthB,,) = brain.venues(1);
        assertEq(rEthA, SEED_ETH);
        assertEq(rEthB, SEED_ETH);
    }

    function test_noGapNoCallbacks() public view {
        assertEq(sys.count(), 0);
        (uint256 gap,) = brain.currentGap();
        assertEq(gap, 0);
    }

    function test_smallGapIgnored() public {
        vm.recordLogs();
        makerA.open(true, 0.2 ether); // ~0.4% move, below the 0.8% threshold
        _feedSyncs();
        assertEq(sys.count(), 0);
    }

    function test_gapDetectedAndClosed() public {
        vm.recordLogs();
        makerA.open(true, 10 ether); // sell sETH on A: A becomes the cheap venue
        _feedSyncs();

        (uint256 gapBefore, uint8 cheap) = brain.currentGap();
        assertEq(cheap, 0);
        assertGt(gapBefore, 1_500); // roughly a 17% gap

        assertEq(sys.count(), 2, "two legs requested");
        assertEq(sys.get(0).recipient, address(execA), "buy leg on cheap venue");
        assertEq(sys.get(1).recipient, address(execB), "sell leg on expensive venue");
        assertGe(sys.get(0).gasLimit, 100_000, "Reactive ignores gas limits under 100k");

        (uint256 ethBefore, uint256 usdBefore) = _inventory();

        vm.recordLogs();
        _deliver(0);
        _deliver(1);
        _feedSyncs(); // our own legs re-sync the brain; cooldown stops a second run

        (uint256 gapAfter,) = brain.currentGap();
        assertLt(gapAfter, gapBefore / 5, "gap mostly closed");
        assertEq(sys.count(), 2, "no extra run inside cooldown");

        (uint256 ethAfter, uint256 usdAfter) = _inventory();
        assertGe(ethAfter, ethBefore, "sETH inventory not reduced");
        assertGt(usdAfter, usdBefore, "sUSD profit");
        emit log_named_decimal_uint("profit sUSD", usdAfter - usdBefore, 18);
        emit log_named_uint("gap before bps", gapBefore);
        emit log_named_uint("gap after bps", gapAfter);
    }

    function test_cooldownThenSecondRun() public {
        vm.recordLogs();
        makerA.open(true, 10 ether);
        _feedSyncs();
        _deliver(0);
        _deliver(1);
        vm.recordLogs();
        makerA.open(true, 10 ether); // new gap inside the cooldown window
        _feedSyncs();
        assertEq(sys.count(), 2, "blocked by cooldown");

        vm.warp(block.timestamp + 9);
        vm.recordLogs();
        makerA.open(true, 1 ether);
        _feedSyncs();
        assertEq(sys.count(), 4, "second run after cooldown");
        assertEq(brain.runId(), 2);
    }

    function test_executorRejectsNonProxy() public {
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(this), PROXY));
        execA.executeLeg(address(brain), 1, true, 1 ether, 0, 0);
    }

    function test_executorRejectsWrongReactiveSender() public {
        vm.prank(PROXY);
        vm.expectRevert(
            abi.encodeWithSelector(AbstractCallback.CallbackNotAuthorized.selector, address(0xBAD), address(brain))
        );
        execA.executeLeg(address(0xBAD), 1, true, 1 ether, 0, 0);
    }

    function test_brainRejectsNonSystem() public {
        IReactive.LogRecord memory rec;
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(this), SYSTEM));
        brain.react(rec);
    }

    function test_legSkippedWhenPriceMoved() public {
        vm.recordLogs();
        makerA.open(true, 10 ether);
        _feedSyncs();

        // Someone else closes the gap on A before our buy leg lands.
        usd.mint(address(this), 60_000 ether);
        usd.approve(address(poolA), type(uint256).max);
        poolA.swapExactIn(false, 60_000 ether, 0, address(this));

        uint256 ethBefore = eth.balanceOf(address(execA));
        vm.recordLogs();
        _deliver(0); // must not revert
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool skipped;
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].topics[0] == SnapExecutor.LegSkipped.selector) skipped = true;
        }
        assertTrue(skipped, "leg skipped");
        assertEq(eth.balanceOf(address(execA)), ethBefore, "no trade made");
    }

    function test_onlyOwnerAdmin() public {
        vm.prank(address(0xBEEF));
        vm.expectRevert(SnapbackBrain.NotOwner.selector);
        brain.setParams(100, 8, 5 ether, 50);

        vm.expectRevert(SnapbackBrain.BadParams.selector);
        brain.setParams(40, 8, 5 ether, 50); // threshold below round-trip fees
    }

    /// @dev Any gap the brain acts on should end smaller and leave the executors no worse off.
    function testFuzz_arbNeverLoses(uint256 amount, bool sellEth) public {
        amount = sellEth ? bound(amount, 0.5 ether, 20 ether) : bound(amount, 1_500 ether, 60_000 ether);
        vm.recordLogs();
        makerA.open(sellEth, amount);
        _feedSyncs();
        (uint256 gapBefore,) = brain.currentGap();
        if (sys.count() == 0) return; // below threshold or unprofitable: nothing to check

        (uint256 ethBefore, uint256 usdBefore) = _inventory();
        vm.recordLogs();
        _deliver(0);
        _deliver(1);
        _feedSyncs();
        (uint256 gapAfter,) = brain.currentGap();
        assertLt(gapAfter, gapBefore, "gap shrinks");
        (uint256 ethAfter, uint256 usdAfter) = _inventory();
        assertGe(ethAfter, ethBefore, "never loses sETH");
        assertGt(usdAfter, usdBefore, "always gains sUSD");
    }
}
