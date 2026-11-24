#!/usr/bin/env node
/* eslint-disable */
// Creates deploy/.env.local-test for running the production stack on a dev
// machine (deploy/scripts/local.ps1). Supabase/Gemini values are read from the
// existing service .env files; every internal secret and DB password is a new
// random value. Never prints secrets. Refuses to overwrite an existing file.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..', '..');
const target = path.join(root, 'deploy', '.env.local-test');
if (fs.existsSync(target)) {
  console.log('deploy/.env.local-test already exists, keeping it.');
  process.exit(0);
}

const parse = (rel) => {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(
    fs
      .readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter((line) => /^[A-Z0-9_]+=/.test(line))
      .map((line) => {
        const i = line.indexOf('=');
        return [line.slice(0, i), line.slice(i + 1).replace(/^["']|["']$/g, '')];
      }),
  );
};
const backend = parse('backend/.env');
const ai = parse('ai-service/.env');
const interview = parse('interview-service/.env');
const rootEnv = parse('.env');
const pick = (...values) => values.find((v) => v && v.trim()) || '';
const secret = () => crypto.randomBytes(24).toString('hex');

const values = {
  // Plain HTTP on localhost; the local-test override sets the gateway addresses.
  API_DOMAIN: 'gateway',
  INTERVIEW_DOMAIN: ':8081',
  PUBLIC_API_URL: 'http://gateway/api',
  FRONTEND_SITE_URL: 'http://localhost:3000',
  CORS_ORIGIN: 'http://localhost:3000',
  INTERVIEW_WEB_ORIGIN: 'http://127.0.0.1:4174',
  INTERVIEW_CORS_ORIGINS: 'http://127.0.0.1:4174,http://localhost:3000',

  POSTGRES_SUPERUSER_PASSWORD: secret(),
  CORE_DB_PASSWORD: secret(),
  NOTIFICATION_DB_PASSWORD: secret(),
  BILLING_DB_PASSWORD: secret(),
  RABBITMQ_USER: 'app',
  RABBITMQ_PASSWORD: secret(),
  INTERNAL_SERVICE_TOKEN: secret(),

  SUPABASE_URL: pick(backend.SUPABASE_URL, rootEnv.SUPABASE_URL, ai.SUPABASE_URL),
  SUPABASE_PUBLISHABLE_KEY: pick(backend.SUPABASE_PUBLISHABLE_KEY, rootEnv.SUPABASE_PUBLISHABLE_KEY),
  SUPABASE_SECRET_KEY: pick(backend.SUPABASE_SECRET_KEY),
  SUPABASE_SERVICE_ROLE_KEY: pick(ai.SUPABASE_SERVICE_ROLE_KEY, interview.SUPABASE_SERVICE_ROLE_KEY),
  SUPABASE_STORAGE_BUCKET: pick(backend.SUPABASE_STORAGE_BUCKET, 'resumes'),

  GEMINI_API_KEY: pick(ai.GEMINI_API_KEY),
  INTERVIEW_GEMINI_API_KEY: pick(interview.GEMINI_API_KEY),
  EMBEDDING_PROVIDER: 'modal',
  MODAL_EMBEDDING_URL: pick(ai.MODAL_EMBEDDING_URL),
  MODAL_PROXY_TOKEN_ID: pick(ai.MODAL_PROXY_TOKEN_ID),
  MODAL_PROXY_TOKEN_SECRET: pick(ai.MODAL_PROXY_TOKEN_SECRET),

  INTERVIEW_SYSTEM_API_KEY: secret(),
  INTERVIEW_CALLBACK_SECRET: secret(),
  INTERVIEW_LAUNCH_TOKEN_SECRET: secret(),
  INTERVIEW_ACCESS_TOKEN_SECRET: secret(),
  INTERVIEW_OTP_SECRET: secret(),
  INTERVIEW_OTP_PROVIDER: 'console',

  // Local stack only: sandbox checkout, never PayOS.
  ALLOW_MOCK_PAYMENT: 'true',
};

const required = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
const missing = required.filter((key) => !values[key]);
if (missing.length) {
  console.error(`Missing in backend/.env or ai-service/.env: ${missing.join(', ')}`);
  process.exit(1);
}

fs.writeFileSync(
  target,
  Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n') + '\n',
);
const empty = Object.entries(values).filter(([, v]) => !v).map(([k]) => k);
console.log('Created deploy/.env.local-test' + (empty.length ? ` (empty, optional: ${empty.join(', ')})` : ''));
