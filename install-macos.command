#!/bin/bash
# yuliao-wms-skill installer (macOS / Linux)
# Double-click on macOS (or run in Terminal: bash install-macos.command)
set -e
cd "$(dirname "$0")"

echo "============================================"
echo "  yuliao-wms-skill installer for dsh"
echo "============================================"
echo
echo "This installs the WMS/ERP assistant plugins into your local"
echo "deepseek-harness (dsh) source checkout. Prerequisites:"
echo "  - dsh source cloned (github.com/deepseek-ai/deepseek-harness)"
echo "  - Node.js >= 24.9 and pnpm installed"
echo

read -rp "Enter the full path of your dsh repo (e.g. ~/idea-work/deepseek-harness): " DSH_DIR
DSH_DIR="${DSH_DIR/#\~/$HOME}"
DSH_DIR="${DSH_DIR%/}"

if [ ! -f "$DSH_DIR/pnpm-workspace.yaml" ] || [ ! -f "$DSH_DIR/packages/bundle/web-app/cordis.patch.yml" ]; then
  echo
  echo "[ERROR] \"$DSH_DIR\" does not look like a dsh repo."
  echo "Please clone deepseek-harness first, then re-run this installer."
  read -rp "Press Enter to close..."
  exit 1
fi

echo
echo "[1/4] Copying plugin packages..."
mkdir -p "$DSH_DIR/packages/experimental" "$DSH_DIR/overlays"
rm -rf "$DSH_DIR/packages/experimental/wms-ai" "$DSH_DIR/packages/experimental/wms-llm-bridge"
cp -R packages/wms-ai "$DSH_DIR/packages/experimental/wms-ai"
cp -R packages/wms-llm-bridge "$DSH_DIR/packages/experimental/wms-llm-bridge"
cp -f overlays/wms-dsh-bridge.yml "$DSH_DIR/overlays/"
echo "      OK"

echo "[2/4] Registering plugins (idempotent patch)..."
node patches/apply-wms-patch.mjs "$DSH_DIR"

# 优先使用 Node 24（dsh 要求 >= 24.9；系统里若有旧版 Node 会抢占 PATH）
if [ -d "/opt/homebrew/opt/node@24/bin" ]; then
  export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
fi
unset NODE_OPTIONS

echo "[3/4] pnpm install (may take a few minutes)..."
(cd "$DSH_DIR" && pnpm install)

echo "[4/4] Building plugins (this can take several minutes)..."
# 先单独编译两个新包：它们不在 tsconfig.host.json 的项目引用图里，全量 tsc 不会
# 编译它们；不先产出 lib/types，后面的 tsdown 会报 "Cannot find entry"。
(cd "$DSH_DIR" && node node_modules/typescript/bin/tsc -b packages/experimental/wms-ai packages/experimental/wms-llm-bridge)
# 再走 dsh 仓库自身的构建流程：产出 host bundle（lib/index.js）与
# client bundle（lib/client.js），并处理实验包隔离校验。
(cd "$DSH_DIR" && pnpm run build:lib)

echo
echo "============================================"
echo "  INSTALL SUCCESSFUL"
echo "============================================"
echo "Start dsh web with:"
echo "  cd $DSH_DIR"
echo "  pnpm dsh web --patch ./overlays/wms-dsh-bridge.yml"
echo "Then open the web UI and type /yuliao-wms in the chat box."
echo
read -rp "Press Enter to close..."
