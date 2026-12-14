#!/bin/bash
# 全量回归批跑：17 套测试串行执行，输出每套汇总行
cd "C:/Users/lkbin/WorkBuddy/2026-10-05-17-41-33"
export NODE_PATH="C:/Users/lkbin/.workbuddy/binaries/node/workspace/node_modules"
# Node 版本会随环境升级（曾因写死 22.22.2-6 导致全部测试跑不起来）→ 自动挑最新版本
NODE_BIN=$(ls -d C:/Users/lkbin/.workbuddy/binaries/node/versions/*/node.exe 2>/dev/null | grep -v '/current/' | sort -V | tail -1)
NODE="${NODE:-$NODE_BIN}"
[ -x "$NODE" ] || NODE="node"   # 兜底：用 PATH 里的 node

PASS=0; FAILED=0
for f in ai_ocr_test.js background_test.js center_test.js collapse_test.js color_test.js copy_hard_test.js copy_test.js e2e_test.js fs_data_test.js fu_test.js head_default_test.js hotkey_test.js layout_test.js ocr_enh_test.js ocr_test.js onboard_test.js prefix_test.js project_test.js punct_gap_test.js punct_test.js regression_test.js responsive_test.js val_edit_test.js; do
  [ -f "$f" ] || { echo "MISSING  $f"; continue; }
  out=$("$NODE" "$f" 2>&1)
  rc=$?
  # 提取汇总行
  sum=$(echo "$out" | grep -E "结果：|全部通过|✓|✗" | tail -2 | tr '\n' ' ')
  if [ $rc -eq 0 ] && ! echo "$out" | grep -q "FAIL"; then
    echo "PASS     $f  | $sum"
    PASS=$((PASS+1))
  else
    echo "FAIL     $f  | $sum"
    echo "$out" | grep "FAIL" | head -8 | sed 's/^/         /'
    FAILED=$((FAILED+1))
  fi
done
echo "=========================================="
echo "批跑结果：$PASS 套通过 / $FAILED 套失败"
