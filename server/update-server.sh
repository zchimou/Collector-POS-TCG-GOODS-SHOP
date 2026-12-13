#!/bin/sh
# Run in the existing Collector POS ZIP deployment directory.
set -eu
umask 077
fail() { echo "$*" >&2; exit 1; }
[ "$#" -le 1 ] || fail '用法: sh update-server.sh [本地 ZIP 路径]'
[ -f .env ] && [ -d data ] && [ -f pos-web/standalone.js ] &&
  [ -f compose.yaml ] && grep -q 'tcgshop-pos-standalone-sync-v2' sync-core.js ||
  fail '请进入 Collector POS 官方 ZIP 部署目录。'
for tool in tar unzip sha256sum docker cmp mktemp; do
  command -v "$tool" >/dev/null || fail "缺少命令 $tool"
done
docker compose version >/dev/null
docker compose config -q
[ -z "${COMPOSE_FILE:-}" ] && [ ! -e compose.override.yaml ] && [ ! -e compose.override.yml ] ||
  fail '检测到自定义 Compose 文件，请手动升级。'
mkdir .collector-update.lock || fail '已有更新任务或上次异常退出，请先检查。'
phase=prepare
finish() {
  rc=$?
  trap - EXIT HUP INT TERM
  set +e
  if [ "$phase" = replace ]; then
    echo '更新失败，尝试恢复旧程序，保留当前数据。' >&2
    tar -xzf "$backup/program.tar.gz" && docker compose up -d --build ||
      echo "恢复未完成，请检查 $backup" >&2
  elif [ "$phase" = stopping ]; then
    docker compose start || echo '请检查原容器状态。' >&2
  fi
  rmdir .collector-update.lock
  exit "$rc"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM
backup=$(mktemp -d ../collector-pos-backup.XXXXXXXX)
echo "备份位置 $(cd "$backup" && pwd)"
zip="$backup/server.zip"
if [ "$#" -eq 1 ]; then
  cp -- "$1" "$zip"
else
  curl -fL --retry 3 --connect-timeout 15 --max-time 300 \
    https://github.com/zchimou/Collector-POS-TCG-GOODS-SHOP/releases/download/v1.0.1/Collector-POS-Server-v1.0.1.zip -o "$zip"
fi
expected=001cde2d006319944f4d332e1b6b585b1cc5d7a4648b44799b747c09cd4ef844
actual=$(sha256sum "$zip")
[ "${actual%% *}" = "$expected" ] || fail '部署包校验失败，服务未停止。'
unzip -q "$zip" -d "$backup/new"
cmp -s compose.yaml "$backup/new/compose.yaml" || fail 'Compose 配置与官方模板不同，请手动升级。'
for entry in "$backup/new"/* "$backup/new"/.dockerignore; do
  [ ! -L "./${entry##*/}" ] || fail '检测到自定义软链接，请手动升级。'
done
tar -czf "$backup/program.tar.gz" .dockerignore Dockerfile Dockerfile.catalog compose.yaml \
  *.js *.cjs *.py install.sh README.md admin-web packing-web pos-web docs
phase=stopping
docker compose stop
tar -czf "$backup/state.tar.gz" .env data
phase=replace
# Extract only the pinned archive. Neither data/ nor .env is in the distribution.
umask 022
unzip -oq "$zip"
sh install.sh
docker compose exec -T pos node -e 'require("fs").accessSync("/app/pos-web/ledger-store.js")'
docker compose ps --status running --services | grep -qx catalog || fail '新品服务未运行。'
phase=done
echo 'Collector POS 1.0.1 服务器升级成功。请核对账本，妥善保管备份。'
