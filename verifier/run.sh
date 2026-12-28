#!/bin/sh
# 一键自验：初始 workspace 应 FAIL（缺陷复现），参考解 solution 应全 PASS，
# 残缺实现 mutation 应被 verifier 检出。需 Node >= 18，无第三方依赖。
set -e
cd "$(dirname "$0")/.."
echo '== candidate: workspace (initial, expected FAIL) =='
node verifier/verify.js workspace || true
echo
echo '== candidate: solution (expected PASS) =='
node verifier/verify.js solution
echo
echo '== mutation check (incomplete implementations must FAIL) =='
node verifier/mutation-check.js
