#!/usr/bin/env bash
# Deploys the full Snapback system across Base Sepolia, Unichain Sepolia and Reactive Lasna.
# Reads PRIVATE_KEY from .env. Writes addresses to deployments/snapback.env.
#
# Order matters on Reactive Omni:
#   1. tokens + pools on both chains (pools NOT seeded yet)
#   2. brain on Lasna (subscribes to both pools' Sync events)
#   3. executors on both chains (they need the brain's address)
#   4. brain.setExecutors
#   5. fund executors, then seed pools (seeding emits Sync, which is how the brain learns reserves)
set -euo pipefail
cd "$(dirname "$0")/.."

PK=$(grep -E '^PRIVATE_KEY=' .env | head -1 | cut -d= -f2- | tr -d '\r" ')
case "$PK" in 0x*) ;; *) PK="0x$PK" ;; esac

BASE_RPC=${BASE_RPC:-https://sepolia.base.org}
UNI_RPC=${UNI_RPC:-https://sepolia.unichain.org}
LASNA_RPC=${LASNA_RPC:-https://lasna-rpc.rnk.dev/}
BASE_ID=84532
UNI_ID=1301
BASE_PROXY=0x476F44b11F5C942c58f4c8E3d0300E5710743585
UNI_PROXY=0x775c9B990ADe401060B78D0e98684eEf8d2466C1

BRAIN_FUNDING=${BRAIN_FUNDING:-1.5ether}    # lREACT for reactive transactions
EXEC_FUNDING=${EXEC_FUNDING:-0.002ether}    # native gas for callback billing on each chain
SEED_ETH=100ether; SEED_USD=300000ether     # pool liquidity: price 3,000 sUSD per sETH
INV_ETH=50ether;   INV_USD=150000ether      # executor inventory on each chain

OUT=deployments/snapback.env
mkdir -p deployments

create() { # rpc, then forge create args; prints the deployed address. Retries on RPC hiccups.
  local rpc=$1; shift
  local out addr try
  for try in 1 2 3; do
    out=$(forge create --broadcast --private-key "$PK" --rpc-url "$rpc" "$@" 2>&1) || true
    addr=$(echo "$out" | awk '/Deployed to/{print $3}')
    if [ -n "$addr" ]; then echo "$addr"; return 0; fi
    echo "create attempt $try failed: $(echo "$out" | grep -iv 'private' | tail -3)" >&2
    sleep 4
  done
  return 1
}
send() { # rpc, then cast send args. Retries on RPC hiccups.
  local rpc=$1; shift
  local out try
  for try in 1 2 3; do
    if out=$(cast send --private-key "$PK" --rpc-url "$rpc" "$@" 2>&1); then return 0; fi
    echo "send attempt $try failed: $(echo "$out" | grep -iv 'private' | tail -3)" >&2
    sleep 4
  done
  return 1
}

echo "== 1. tokens and pools"
B_ETH=$(create "$BASE_RPC" src/snapback/MockToken.sol:MockToken --constructor-args "Snap ETH" sETH)
B_USD=$(create "$BASE_RPC" src/snapback/MockToken.sol:MockToken --constructor-args "Snap USD" sUSD)
B_POOL=$(create "$BASE_RPC" src/snapback/SnapPool.sol:SnapPool --constructor-args "$B_ETH" "$B_USD")
U_ETH=$(create "$UNI_RPC" src/snapback/MockToken.sol:MockToken --constructor-args "Snap ETH" sETH)
U_USD=$(create "$UNI_RPC" src/snapback/MockToken.sol:MockToken --constructor-args "Snap USD" sUSD)
U_POOL=$(create "$UNI_RPC" src/snapback/SnapPool.sol:SnapPool --constructor-args "$U_ETH" "$U_USD")
echo "base pool $B_POOL / unichain pool $U_POOL"

echo "== 2. brain on Lasna"
BRAIN=$(create "$LASNA_RPC" --value "$BRAIN_FUNDING" src/snapback/SnapbackBrain.sol:SnapbackBrain \
  --constructor-args $BASE_ID "$B_POOL" $UNI_ID "$U_POOL")
echo "brain $BRAIN"

echo "== 3. executors and gap makers"
B_EXEC=$(create "$BASE_RPC" --value "$EXEC_FUNDING" src/snapback/SnapExecutor.sol:SnapExecutor \
  --constructor-args $BASE_PROXY "$BRAIN" "$B_POOL")
U_EXEC=$(create "$UNI_RPC" --value "$EXEC_FUNDING" src/snapback/SnapExecutor.sol:SnapExecutor \
  --constructor-args $UNI_PROXY "$BRAIN" "$U_POOL")
B_GAP=$(create "$BASE_RPC" src/snapback/GapMaker.sol:GapMaker --constructor-args "$B_POOL")
U_GAP=$(create "$UNI_RPC" src/snapback/GapMaker.sol:GapMaker --constructor-args "$U_POOL")

cat > "$OUT" <<EOF
BASE_ETH=$B_ETH
BASE_USD=$B_USD
BASE_POOL=$B_POOL
BASE_EXECUTOR=$B_EXEC
BASE_GAPMAKER=$B_GAP
UNI_ETH=$U_ETH
UNI_USD=$U_USD
UNI_POOL=$U_POOL
UNI_EXECUTOR=$U_EXEC
UNI_GAPMAKER=$U_GAP
BRAIN=$BRAIN
EOF

echo "== 4. link executors"
send "$LASNA_RPC" "$BRAIN" "setExecutors(address,address)" "$B_EXEC" "$U_EXEC"

echo "== 5. fund executors and seed pools"
ME=$(cast wallet address --private-key "$PK")
for chain in BASE UNI; do
  if [ $chain = BASE ]; then rpc=$BASE_RPC; e=$B_ETH; u=$B_USD; p=$B_POOL; x=$B_EXEC
  else rpc=$UNI_RPC; e=$U_ETH; u=$U_USD; p=$U_POOL; x=$U_EXEC; fi
  send "$rpc" "$e" "mint(address,uint256)" "$x" $INV_ETH
  send "$rpc" "$u" "mint(address,uint256)" "$x" $INV_USD
  send "$rpc" "$e" "mint(address,uint256)" "$ME" $SEED_ETH
  send "$rpc" "$u" "mint(address,uint256)" "$ME" $SEED_USD
  send "$rpc" "$e" "approve(address,uint256)" "$p" $SEED_ETH
  send "$rpc" "$u" "approve(address,uint256)" "$p" $SEED_USD
  send "$rpc" "$p" "seed(uint256,uint256)" $SEED_ETH $SEED_USD
  echo "$chain seeded"
done

echo "done. addresses in $OUT"
cat "$OUT"
