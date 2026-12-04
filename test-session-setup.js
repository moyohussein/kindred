#!/usr/bin/env node
/**
 * Manual test helper: creates a signed session cookie for testing API endpoints
 */

const crypto = require('crypto');

const fs = require('fs');
const path = require('path');

// Read SESSION_SECRET from .dev.vars or the environment — never hardcode it.
function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  try {
    const vars = fs.readFileSync(path.join(__dirname, '.dev.vars'), 'utf8');
    const match = vars.match(/^SESSION_SECRET=(.+)$/m);
    if (match) return match[1].trim();
  } catch {}
  console.error('SESSION_SECRET not found. Set it in .dev.vars or the environment.');
  process.exit(1);
}

const SESSION_SECRET = loadSecret();
const SESSION_ID = 'test-session-' + crypto.randomBytes(16).toString('hex');

// Web Crypto API polyfill for Node.js
async function signCookie(sessionId, secret) {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(sessionId);
  const signature = hmac.digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
  return `${sessionId}.${signature}`;
}

async function main() {
  const signedCookie = await signCookie(SESSION_ID, SESSION_SECRET);
  
  const sessionData = {
    userId: 'test-user-123',
    login: 'testuser',
    avatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4',
    accessToken: 'fake-token-for-local-testing'
  };

  console.log('Session ID:', SESSION_ID);
  console.log('Signed Cookie:', signedCookie);
  console.log('\nSession Data:', JSON.stringify(sessionData, null, 2));
  console.log('\n# To set up the session, run:');
  console.log(`wrangler kv:key put --local --binding=SESSIONS "session:${SESSION_ID}" '${JSON.stringify(sessionData)}'`);
  console.log('\n# Then use this cookie in your curl requests:');
  console.log(`Cookie: __Host-session=${signedCookie}`);
}

main().catch(console.error);
