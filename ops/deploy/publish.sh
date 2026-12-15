#!/usr/bin/env bash
# Run from a checked-out ops/ directory. The remote runtime.env must already exist.
set -euo pipefail
cd "$(dirname "$0")/.."
release=$(date -u +%Y%m%d%H%M%S)
remote=(ssh -o BatchMode=yes -o StrictHostKeyChecking=yes jobbridge-01)
dir=/opt/jobbridge/staff/releases/$release
"${remote[@]}" "sudo -n test -s /opt/jobbridge/staff/runtime.env && sudo -n install -m 0700 -d $dir"
COPYFILE_DISABLE=1 tar -cf - Dockerfile .dockerignore package*.json access.mjs server.mjs web deploy/{compose.yml,jobbridge-staff.yml} | \
  "${remote[@]}" "sudo -n tar --no-same-owner -xf - -C $dir"
"${remote[@]}" "sudo -n bash -s -- $release" <<'REMOTE'
set -euo pipefail
export STAFF_REVISION=$1
base=/opt/jobbridge/staff
cd "$base/releases/$1"
dc=(docker compose -f deploy/compose.yml)
"${dc[@]}" build
"${dc[@]}" up -d --wait --wait-timeout 60 --no-build
"${dc[@]}" exec -T jobbridge-staff node --input-type=module <<'JS'
const headers={host:"admin.jobbridge.team"}
const http=await import('node:http')
const status=await new Promise((resolve,reject)=>http.get('http://127.0.0.1:3000/',{headers},res=>resolve(res.statusCode)).on('error',reject))
if(status!==403)throw Error('Missing edge protection')
const certs=await fetch(process.env.CF_ISSUER+'/cdn-cgi/access/certs')
if(!certs.ok || !(await certs.json()).keys?.length) throw Error('Access keys unavailable')
const auth=await fetch(process.env.SUPABASE_URL+'/auth/v1/settings',{headers:{apikey:process.env.SUPABASE_ANON_KEY}})
if(!auth.ok)throw Error('Auth unavailable')
JS
conf=/etc/dokploy/traefik/dynamic/jobbridge-staff.yml
if test -f "$conf" && ! cmp -s deploy/jobbridge-staff.yml "$conf"; then
  cp "$conf" previous-route.yml
fi
install -m 0644 deploy/jobbridge-staff.yml "$conf.tmp"
mv "$conf.tmp" "$conf"
for i in 1 2 3 4 5; do
  sleep 2
  if test "$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: admin.jobbridge.team' http://127.0.0.1/)" = 403; then
    ln -sfn "$PWD" "$base/current"
    printf "%s\n" "$STAFF_REVISION" > "$base/active"
    printf 'Active revision %s\n' "$STAFF_REVISION"
    exit 0
  fi
done
echo 'Route verification failed' >&2
exit 1
REMOTE
