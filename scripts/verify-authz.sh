#!/usr/bin/env bash
#
# Authorization checks against a running server.
#
# The assignment says the API will be called directly using the viewer's session, so
# this script does exactly that and asserts the server refuses. It exists because
# "the button is hidden in the UI" is not authorization.
#
#   npm run dev          # in one terminal
#   ./scripts/verify-authz.sh
#
set -uo pipefail

BASE="${BASE_URL:-http://localhost:3000}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

pass=0; fail=0
ok()   { printf '  \033[32mPASS\033[0m  %s\n' "$1"; pass=$((pass+1)); }
bad()  { printf '  \033[31mFAIL\033[0m  %s\n' "$1"; fail=$((fail+1)); }
check(){ [ "$2" = "$3" ] && ok "$1 (got $2)" || bad "$1 (expected $3, got $2)"; }

status(){ curl -s -o "$TMP/body" -w '%{http_code}' "$@"; }
jsonq(){ python3 -c "import sys,json;d=json.load(open('$TMP/body'));print($1)" 2>/dev/null || echo "ERR"; }

echo "Proof Desk — authorization checks against $BASE"
echo

# Establish sessions.
curl -s -c "$TMP/viewer.jar"   -X POST "$BASE/api/session" -H 'content-type: application/json' -d '{"role":"viewer"}'   > /dev/null
curl -s -c "$TMP/reviewer.jar" -X POST "$BASE/api/session" -H 'content-type: application/json' -d '{"role":"reviewer"}' > /dev/null

# A real submission id to aim at, taken with the reviewer session.
status -b "$TMP/reviewer.jar" "$BASE/api/submissions?status=pending&pageSize=1" > /dev/null
TARGET="$(jsonq "d['rows'][0]['publicId']")"
echo "  target submission: $TARGET"
echo

echo "Viewer must not be able to mutate"
code=$(status -b "$TMP/viewer.jar" -X POST "$BASE/api/submissions/$TARGET/decision" \
        -H 'content-type: application/json' -d '{"decision":"approved"}')
check "POST decision as viewer is refused" "$code" "403"

code=$(status -b "$TMP/viewer.jar" -X POST "$BASE/api/bulk-actions" \
        -H 'content-type: application/json' \
        -d '{"action":"approve","filter":{"status":"pending"},"excludedIds":[],"idempotencyKey":"authz-test-key"}')
check "POST bulk-actions as viewer is refused" "$code" "403"

code=$(status -b "$TMP/viewer.jar" "$BASE/api/bulk-actions")
check "GET bulk-actions as viewer is refused" "$code" "403"
echo

echo "Viewer reads are scoped server-side, not merely defaulted"
status -b "$TMP/viewer.jar" "$BASE/api/submissions?status=pending&pageSize=25" > /dev/null
statuses="$(jsonq "sorted({r['status'] for r in d['rows']})")"
check "?status=pending as viewer returns only approved" "$statuses" "['approved']"

has_email="$(jsonq "any('customerEmail' in r for r in d['rows'])")"
check "customer email absent from viewer payload" "$has_email" "False"

status -b "$TMP/reviewer.jar" "$BASE/api/submissions?status=pending&pageSize=5" > /dev/null
r_email="$(jsonq "all('customerEmail' in r for r in d['rows'])")"
check "customer email present for reviewer" "$r_email" "True"
echo

echo "Session cookie cannot be forged"
code=$(status -H 'Cookie: pd_session=eyJyb2xlIjoicmV2aWV3ZXIifQ.forged' \
        -X POST "$BASE/api/submissions/$TARGET/decision" \
        -H 'content-type: application/json' -d '{"decision":"approved"}')
check "hand-edited cookie is rejected" "$code" "401"

code=$(status -X POST "$BASE/api/submissions/$TARGET/decision" \
        -H 'content-type: application/json' -d '{"decision":"approved"}')
check "no session at all is rejected" "$code" "401"
echo

echo "Public form stays open to everyone"
code=$(status -X POST "$BASE/api/submissions" -H 'content-type: application/json' \
        -d '{"customerName":"Authz Probe","customerEmail":"probe@example.com","rating":5,"body":"Submitted with no session at all, which must work.","type":"written"}')
check "public submission without a session succeeds" "$code" "201"
echo

echo "-----------------------------------------"
printf 'passed %d, failed %d\n' "$pass" "$fail"
[ "$fail" -eq 0 ] || exit 1
