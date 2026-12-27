#!/bin/sh
# The guests' page certificate, with Certbot replaced: what is left for the
# panel to read, and asking again. Run in an isolated nginx image with the
# repository mounted at /source.
set -eu

mkdir -p /certs /tmp/guest-test-bin
: > /certs/server.crt
: > /certs/server.key
printf '#!/bin/sh\nwhile :; do sleep 60; done\n' > /tmp/guest-test-bin/nginx
cat > /tmp/guest-test-bin/su-exec <<'EOF'
#!/bin/sh
echo run >> /tmp/guest-test-runs
[ "$(cat /tmp/guest-test-mode)" = ok ] && { echo 'Successfully received certificate.'; exit 0; }
echo 'Detail: Timeout during connect (likely firewall problem)' >&2
exit 1
EOF
chmod +x /tmp/guest-test-bin/nginx /tmp/guest-test-bin/su-exec
export PATH="/tmp/guest-test-bin:$PATH"

wait_for() {
    count=0
    until "$@"; do
        count=$((count + 1))
        [ "$count" -lt 25 ] || { echo "Timed out waiting for $*" >&2; cat /tmp/guest-test.log >&2; exit 1; }
        sleep 1
    done
}

echo fail > /tmp/guest-test-mode
echo wifi.example.com > /certs/portal-domain
sh "${SOURCE:-/source}/nginx/entrypoint.sh" > /tmp/guest-test.log 2>&1 &
wait_for grep -q '^failed 20' /certs/portal-certificate
grep -q 'Timeout during connect' /certs/portal-certificate
grep -q 'Timeout during connect' /tmp/guest-test.log

# Not again by itself for an hour, but at once when the panel asks.
sleep 6
test "$(wc -l < /tmp/guest-test-runs)" -eq 1
echo ok > /tmp/guest-test-mode
: > /certs/portal-retry
wait_for grep -q '^ok 20' /certs/portal-certificate
test ! -e /certs/portal-retry
test "$(wc -l < /certs/portal-certificate)" -eq 1
echo "The guests' page certificate says why it failed, and is asked for again."
