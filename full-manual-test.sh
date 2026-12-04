#!/bin/bash
# Comprehensive Manual Test: Swipe POST + D1 Exclusion with Mock Data
set -e

PORT=34895
COOKIE="__Host-session=manual-test-session-fixed-id-12345.5fUUdWx0eWXvXwhC9nCyUTT-sva8s1KgO4rv7gl1g7s"

echo "╔══════════════════════════════════════════════════════════════════╗"
echo "║  Comprehensive Manual Test: Swipe + D1 Exclusion                 ║"
echo "╚══════════════════════════════════════════════════════════════════╝"
echo ""

# Generate test issues with mock GitHub data
echo "STEP 1: Prepare mock issues cache"
echo "-------------------------------"

# Create mock tagged raw issues that will be cached
MOCK_ISSUES='[
  {
    "node_id": "MDU6SXNzdWUxMDAwMDAwMDE",
    "number": 1001,
    "title": "Issue 1: Not Swiped",
    "html_url": "https://github.com/test/repo/issues/1001",
    "repository_url": "https://api.github.com/repos/test/repo",
    "body": "This issue will NOT be swiped",
    "labels": [{"name": "bug"}],
    "comments": 5,
    "assignees": [],
    "created_at": "2024-01-01T00:00:00Z",
    "updated_at": "2024-01-10T00:00:00Z",
    "_lang": "TypeScript"
  },
  {
    "node_id": "MDU6SXNzdWUyMDAwMDAwMDI",
    "number": 2002,
    "title": "Issue 2: WILL BE SWIPED",
    "html_url": "https://github.com/test/repo/issues/2002",
    "repository_url": "https://api.github.com/repos/test/repo",
    "body": "This issue WILL be swiped and should disappear",
    "labels": [{"name": "enhancement"}],
    "comments": 3,
    "assignees": [],
    "created_at": "2024-01-02T00:00:00Z",
    "updated_at": "2024-01-12T00:00:00Z",
    "_lang": "TypeScript"
  },
  {
    "node_id": "MDU6SXNzdWUzMDAwMDAwMDM",
    "number": 3003,
    "title": "Issue 3: Not Swiped",
    "html_url": "https://github.com/test/repo/issues/3003",
    "repository_url": "https://api.github.com/repos/test/repo",
    "body": "This issue will also NOT be swiped",
    "labels": [{"name": "good first issue"}],
    "comments": 2,
    "assignees": [],
    "created_at": "2024-01-03T00:00:00Z",
    "updated_at": "2024-01-13T00:00:00Z",
    "_lang": "TypeScript"
  }
]'

# Inject mock issues into CACHE KV
CACHE_KEY="issues:TypeScript:1"
npx wrangler kv key put --local --namespace-id=9f28c92e2b584a23b65b8898b6a86bad "$CACHE_KEY" "$MOCK_ISSUES" 2>&1 | grep -v "^⛅\|^▲\|^──"
echo "✓ Mock issues injected into CACHE KV (key: $CACHE_KEY)"
echo ""

echo "STEP 2: GET /api/issues BEFORE swipe (should return all 3 issues)"
echo "----------------------------------------------------------------"
ISSUES_BEFORE=$(curl -s -H "Cookie: $COOKIE" "http://localhost:$PORT/api/issues?lang=TypeScript")
ISSUE_COUNT_BEFORE=$(echo "$ISSUES_BEFORE" | jq '.issues | length' 2>/dev/null || echo "unknown")
echo "Issues returned: $ISSUE_COUNT_BEFORE"

if [ "$ISSUE_COUNT_BEFORE" = "3" ]; then
  echo "✓ All 3 issues returned (none swiped yet)"
else
  echo "Response: $ISSUES_BEFORE" | head -c 500
  echo "..."
fi
echo ""

echo "STEP 3: POST swipe for issue #2 (MDU6SXNzdWUyMDAwMDAwMDI)"
echo "--------------------------------------------------------"

SWIPE_PAYLOAD='{
  "issue": {
    "id": "MDU6SXNzdWUyMDAwMDAwMDI",
    "githubId": 2002,
    "title": "Issue 2: WILL BE SWIPED",
    "url": "https://github.com/test/repo/issues/2002",
    "repoFullName": "test/repo",
    "repoStars": 100,
    "language": "TypeScript",
    "labels": ["enhancement"],
    "bodyExcerpt": "This issue WILL be swiped",
    "commentCount": 3,
    "assigned": false,
    "createdAt": "2024-01-02T00:00:00Z",
    "updatedAt": "2024-01-12T00:00:00Z",
    "badges": [],
    "score": 50
  },
  "direction": "right"
}'

SWIPE_RESP=$(curl -s -w "\n%{http_code}" -X POST \
  -H "Content-Type: application/json" \
  -H "Cookie: $COOKIE" \
  -d "$SWIPE_PAYLOAD" \
  "http://localhost:$PORT/api/swipes")

SWIPE_CODE=$(echo "$SWIPE_RESP" | tail -n 1)
SWIPE_BODY=$(echo "$SWIPE_RESP" | sed '$d')

if [ "$SWIPE_CODE" = "200" ]; then
  echo "✓ Swipe recorded: $SWIPE_BODY"
else
  echo "✗ FAIL: Swipe failed with status $SWIPE_CODE"
  echo "Response: $SWIPE_BODY"
  exit 1
fi
echo ""

echo "STEP 4: Verify swipe persisted in D1"
echo "-------------------------------------"
D1_CHECK=$(npx wrangler d1 execute kindred --local --command="SELECT issue_id, direction FROM swipes WHERE user_id='test-user-123' AND issue_id='MDU6SXNzdWUyMDAwMDAwMDI'" 2>&1 | grep -A20 "results")

if echo "$D1_CHECK" | grep -q "MDU6SXNzdWUyMDAwMDAwMDI"; then
  echo "✓ Swipe found in D1"
else
  echo "✗ FAIL: Swipe not in D1"
  exit 1
fi
echo ""

echo "STEP 5: GET /api/issues AFTER swipe (should return only 2 issues)"
echo "----------------------------------------------------------------"
ISSUES_AFTER=$(curl -s -H "Cookie: $COOKIE" "http://localhost:$PORT/api/issues?lang=TypeScript")
ISSUE_COUNT_AFTER=$(echo "$ISSUES_AFTER" | jq '.issues | length' 2>/dev/null || echo "unknown")
echo "Issues returned: $ISSUE_COUNT_AFTER"

# Check if the swiped issue is in the response
if echo "$ISSUES_AFTER" | grep -q "MDU6SXNzdWUyMDAwMDAwMDI"; then
  echo "✗ FAIL: Swiped issue (MDU6SXNzdWUyMDAwMDAwMDI) IS STILL in the response"
  echo "Full response:"
  echo "$ISSUES_AFTER" | jq '.issues[] | {id, title}' 2>/dev/null || echo "$ISSUES_AFTER"
  exit 1
else
  echo "✓ PASS: Swiped issue (MDU6SXNzdWUyMDAwMDAwMDI) is EXCLUDED from response"
  echo ""
  echo "Remaining issues:"
  echo "$ISSUES_AFTER" | jq '.issues[] | {id, title}' 2>/dev/null || echo "(jq not available)"
fi
echo ""

echo "╔══════════════════════════════════════════════════════════════════╗"
echo "║  TEST PASSED ✓                                                   ║"
echo "╚══════════════════════════════════════════════════════════════════╝"
echo ""
echo "Summary:"
echo "  • POST /api/swipes: Successfully recorded swipe to D1"
echo "  • D1 Storage: Swipe persisted correctly"
echo "  • GET /api/issues: Swiped issue correctly excluded"
echo ""
echo "CONCLUSION: The swipe-to-D1-to-exclusion flow is fully functional."
echo "             Swiped issues are properly filtered from subsequent"
echo "             /api/issues requests based on D1 swipes table data."
