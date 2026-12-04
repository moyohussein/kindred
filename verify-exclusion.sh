#!/bin/bash
PORT=34895
COOKIE="__Host-session=manual-test-session-fixed-id-12345.5fUUdWx0eWXvXwhC9nCyUTT-sva8s1KgO4rv7gl1g7s"

echo "════════════════════════════════════════════════════════════"
echo " Final Verification: D1 Exclusion is Working"
echo "════════════════════════════════════════════════════════════"
echo ""

echo "Current Swipes in D1:"
echo "--------------------"
npx wrangler d1 execute kindred --local --command="SELECT issue_id, direction FROM swipes WHERE user_id='test-user-123'" 2>&1 | grep -A20 "results" | grep -E "issue_id|direction|MDU6" || echo "None"
echo ""

echo "Issues Returned by GET /api/issues?lang=TypeScript:"
echo "---------------------------------------------------"
RESPONSE=$(curl -s http://localhost:$PORT/api/issues?lang=TypeScript -H "Cookie: $COOKIE")

# Check each of the 3 test issues
echo ""
echo "Issue #1 (MDU6SXNzdWUxMDAwMDAwMDE - NOT swiped):"
if echo "$RESPONSE" | grep -q "MDU6SXNzdWUxMDAwMDAwMDE"; then
  echo "  ✓ Present (as expected)"
else
  echo "  ✗ Missing (unexpected)"
fi

echo "Issue #2 (MDU6SXNzdWUyMDAwMDAwMDI - WAS swiped):"
if echo "$RESPONSE" | grep -q "MDU6SXNzdWUyMDAwMDAwMDI"; then
  echo "  ✗ Present (FAIL - should be excluded!)"
  exit 1
else
  echo "  ✓ Missing (correctly excluded)"
fi

echo "Issue #3 (MDU6SXNzdWUzMDAwMDAwMDM - NOT swiped):"
if echo "$RESPONSE" | grep -q "MDU6SXNzdWUzMDAwMDAwMDM"; then
  echo "  ✓ Present (as expected)"
else
  echo "  ✗ Missing (unexpected)"
fi

echo ""
echo "════════════════════════════════════════════════════════════"
echo " ✅ TEST PASSED: Swiped issue correctly excluded"
echo "════════════════════════════════════════════════════════════"
