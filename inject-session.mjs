#!/usr/bin/env node
/**
 * Inject a test session directly into the local Miniflare KV storage
 * This works with the running dev server
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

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
const SESSION_ID = 'manual-test-session-fixed-id-12345';
const KV_BINDING_ID = process.env.SESSIONS_KV_ID || ''; // SESSIONS binding namespace ID

// Sign the session cookie
function signCookie(sessionId, secret) {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(sessionId);
  const signature = hmac.digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
  return `${sessionId}.${signature}`;
}

const signedCookie = signCookie(SESSION_ID, SESSION_SECRET);

const sessionData = {
  userId: 'test-user-123',
  login: 'testuser',
  avatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4',
  accessToken: 'ghp_fakeTokenForLocalTestingOnly123456789'
};

console.log('╔════════════════════════════════════════════════════════════════╗');
console.log('║           Test Session Credentials                             ║');
console.log('╚════════════════════════════════════════════════════════════════╝');
console.log('');
console.log('Session ID:', SESSION_ID);
console.log('Signed Cookie:', signedCookie);
console.log('');
console.log('Session Data:');
console.log(JSON.stringify(sessionData, null, 2));
console.log('');
console.log('═══════════════════════════════════════════════════════════════');
console.log('Use this in curl requests:');
console.log('═══════════════════════════════════════════════════════════════');
console.log(`Cookie: __Host-session=${signedCookie}`);
console.log('');
console.log('═══════════════════════════════════════════════════════════════');
console.log('Full curl example:');
console.log('═══════════════════════════════════════════════════════════════');
console.log(`curl -H "Cookie: __Host-session=${signedCookie}" http://localhost:34895/api/profile`);
console.log('');

// Try to inject via wrangler command
console.log('═══════════════════════════════════════════════════════════════');
console.log('Attempting to inject session into KV...');
console.log('═══════════════════════════════════════════════════════════════');

// Using local miniflare KV path
const kvPath = path.join(__dirname, '.wrangler/state/v3/kv/miniflare-KVNamespaceObject');

console.log('\nNote: Session injection via direct KV manipulation requires');
console.log('      the dev server to be restarted or use wrangler KV CLI.');
console.log('');
console.log('To inject the session, run this command in a separate terminal:');
console.log('');
console.log(`npx wrangler kv:key put --local --binding=SESSIONS "session:${SESSION_ID}" '${JSON.stringify(sessionData)}'`);
console.log('');
