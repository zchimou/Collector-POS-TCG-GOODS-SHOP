#!/bin/sh
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
docker compose version >/dev/null
if [ ! -f .env ]; then
  umask 077
  key=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  test "${#key}" -eq 64
  (set -C; printf 'SYNC_TOKEN=%s\nPOS_PORT=5780\n' "$key" > .env)
fi
docker compose up -d --build
attempt=0
until docker compose exec -T pos node -e '
  fetch("http://127.0.0.1:3000/api/health",{headers:{Authorization:"Bearer "+process.env.SYNC_TOKEN}})
    .then(async r=>{const h=await r.json();if(!r.ok||h.schema!=="tcgshop-pos-standalone-sync-v2")process.exit(1)})
    .catch(()=>process.exit(1));'; do
  attempt=$((attempt+1))
  test "$attempt" -lt 15 || { docker compose logs --tail=30 pos; exit 1; }
  sleep 1
done
docker compose ps
printf '%s\n' '部署完成。默认端口 5780，同步密钥在本机 .env 的 SYNC_TOKEN 项。'
