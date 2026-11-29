#!/usr/bin/env bash
# Integral validation on the disposable final-state checkouts (no Gradle, no Android). Sequential to avoid contention.
LF=C:/sf-final-20261116/clone-lf
CRLF=C:/sf-final-20261116/clone-crlf
O="C:/Users/nesto/AppData/Local/Temp/claude/79a6dc345b3b8617/6d934d60-e39b-49f5-aa99-bdd1f800e9c7/scratchpad/eol/integral"
J=node_modules/jest/bin/jest.js
run() { local dir=$1 name=$2; shift 2; date; (cd "$dir" && node $J --ci "$@" --json --outputFile="$O/$name.json" > "$O/$name.txt" 2>&1); echo "$name exit $?"; grep -aE "^Test Suites:|^Tests:|^Time:" "$O/$name.txt"; }
# 1-5 targeted suites in the clean LF checkout (cold cache)
run $LF I1-targeted --runInBand --cacheDirectory "$O/cache-targeted" \
  __tests__/transactionsScreen.test.tsx __tests__/subscriptionInterface.test.tsx __tests__/phaseC3AFixtureR10.test.ts \
  __tests__/subscriptionAtomicityPhase4.test.ts __tests__/realSQLiteTransactionQueue.test.ts \
  $(cd $LF && ls __tests__/*.test.ts* | grep -iE "atomic|Coordination|Maintenance|creditCardAssociationScaling")
(cd $LF && for i in 1 2 3; do node $J --ci --runInBand -t "maintenance requests share" --cacheDirectory "$O/cache-targeted" __tests__/subscriptionAtomicityPhase4.test.ts > "$O/I2-only-maintenance-$i.txt" 2>&1; echo "only-maintenance $i exit $?"; done)
(cd $LF && node $J --ci --runInBand --cacheDirectory "$O/cache-targeted" --config jest.reproductions.config.js > "$O/I3-reproductions.txt" 2>&1; echo "reproductions exit $?"; grep -aE "^Tests:" "$O/I3-reproductions.txt")
# 6-8 full Jest in the clean LF checkout
run $LF I4-lf-serial-cold --runInBand --cacheDirectory "$O/cache-lf-serial"
run $LF I5-lf-parallel-cold --cacheDirectory "$O/cache-lf-parallel"
run $LF I6-lf-serial-warm-1 --runInBand --cacheDirectory "$O/cache-lf-serial"
run $LF I7-lf-serial-warm-2 --runInBand --cacheDirectory "$O/cache-lf-serial"
run $LF I8-lf-serial-warm-3 --runInBand --cacheDirectory "$O/cache-lf-serial"
# CRLF disposable checkout with the new policy
run $CRLF I9-crlf-parallel-cold --cacheDirectory "$O/cache-crlf-parallel"
run $CRLF I10-crlf-serial-cold --runInBand --cacheDirectory "$O/cache-crlf-serial"
date
