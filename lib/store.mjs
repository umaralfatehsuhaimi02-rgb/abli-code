import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import {
  DAILY_FREE_TOKEN_LIMIT,
  freePoolLimit,
  isFreeForPlan,
  poolWeight,
  DEFAULT_MODELS,
  PLANS,
  PLATFORM_PRESETS,
  calculateCostUsd
} from './pricing.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = process.env.ABLI_DATA_DIR || path.join(ROOT_DIR, '.abli-data');
const STATE_PATH = path.join(DATA_DIR, 'state.json');

export function loadEnvFile() {
  return { ...process.env };
}

function defaultProvidersFromEnv() {
  const env = process.env;
  const keyFor = (id) => (id === 'custom' ? env.CUSTOM_OPENAI_API_KEY : env[id.toUpperCase() + '_API_KEY']) || '';
  const keyMap = Object.fromEntries(PLATFORM_PRESETS.map((p) => [p.id, keyFor(p.id)]));
  return PLATFORM_PRESETS.map((p) => ({
    id: p.id,
    name: p.name,
    baseUrl: p.id === 'custom' && env.CUSTOM_OPENAI_BASE_URL ? env.CUSTOM_OPENAI_BASE_URL : p.baseUrl,
    apiKey: keyMap[p.id] || '',
    enabled: Boolean(keyMap[p.id])
  }));
}

function createInitialState() {
  return {
    settings: {
      appUrl: process.env.APP_URL || 'http://localhost:4747',
      contactEmail: process.env.CONTACT_EMAIL || 'umaralfatehsuhaimi02@gmail.com',
      adminEmail: process.env.ADMIN_EMAIL || 'umaralfatehsuhaimi02@gmail.com',
      supabaseUrl: process.env.SUPABASE_URL || '',
      supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY || '',
      supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
      resendApiKey: process.env.RESEND_API_KEY || '',
      brevoApiKey: process.env.BREVO_API_KEY || '',
      brevoTemplateId: process.env.BREVO_TEMPLATE_ID || '',
      stripePublishableKey: process.env.STRIPE_PUBLISHABLE_KEY || '',
      emailFrom: process.env.EMAIL_FROM || 'Abli Code <onboarding@resend.dev>',
      stripeSecretKey: process.env.STRIPE_SECRET_KEY || '',
      stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || ''
    },
    providers: defaultProvidersFromEnv(),
    models: DEFAULT_MODELS,
    users: [],
    verificationCodes: [],
    sessions: [],
    usageLedger: [],
    transactions: [],
    chatSessions: [],
    processedStripeSessions: []
  };
}

function syncDefaultModels(existing = []) {
  const map = new Map(existing.map((m) => [m.slug, m]));
  for (const def of DEFAULT_MODELS) {
    const prev = map.get(def.slug);
    map.set(def.slug, prev ? { ...prev, ...def } : def);
  }
  const keep = new Set(DEFAULT_MODELS.map((m) => m.slug));
  return Array.from(map.values()).filter((m) => keep.has(m.slug));
}

function mergeSettings(base, saved = {}) {
  const out = { ...base, ...saved };
  for (const [k, v] of Object.entries(base)) if (v) out[k] = v;
  return out;
}

function syncProviders(saved = [], base = []) {
  const prev = new Map(saved.map((p) => [p.id, p]));
  return base.map((b) => {
    const old = prev.get(b.id);
    const apiKey = b.apiKey || old?.apiKey || '';
    const baseUrl = b.id === 'custom' ? b.baseUrl || old?.baseUrl || '' : b.baseUrl;
    return { ...b, baseUrl, apiKey, enabled: Boolean(apiKey) };
  });
}

const ENC_PREFIX = 'enc:v1:';
const SECRET_SETTINGS = ['supabaseServiceRoleKey', 'brevoApiKey', 'resendApiKey', 'stripeSecretKey', 'stripeWebhookSecret'];
let dataKeyCache = null;

// Key that protects saved API keys. Set ABLI_ENCRYPTION_KEY on your server so it never sits next to the data.
async function loadDataKey() {
  if (dataKeyCache) return dataKeyCache;
  const fromEnv = (process.env.ABLI_ENCRYPTION_KEY || '').trim();
  if (fromEnv) {
    dataKeyCache = crypto.createHash('sha256').update(fromEnv).digest();
    return dataKeyCache;
  }
  await fs.mkdir(DATA_DIR, { recursive: true });
  const keyPath = path.join(DATA_DIR, 'secret.key');
  try {
    dataKeyCache = Buffer.from((await fs.readFile(keyPath, 'utf8')).trim(), 'hex');
  } catch {
    dataKeyCache = crypto.randomBytes(32);
    await fs.writeFile(keyPath, dataKeyCache.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  }
  return dataKeyCache;
}

export function encryptSecret(plain, key) {
  if (!plain || String(plain).startsWith(ENC_PREFIX)) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return ENC_PREFIX + Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64');
}

export function decryptSecret(value, key) {
  if (!value || !String(value).startsWith(ENC_PREFIX)) return value;
  try {
    const raw = Buffer.from(String(value).slice(ENC_PREFIX.length), 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

function mapSecrets(state, fn) {
  const out = JSON.parse(JSON.stringify(state));
  for (const p of out.providers || []) if (p.apiKey) p.apiKey = fn(p.apiKey);
  for (const k of SECRET_SETTINGS) if (out.settings?.[k]) out.settings[k] = fn(out.settings[k]);
  return out;
}

let stateCache = null;

export async function getState() {
  if (stateCache) return stateCache;
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(STATE_PATH, 'utf8');
    const dataKey = await loadDataKey();
    const parsed = mapSecrets(JSON.parse(raw), (v) => decryptSecret(v, dataKey));
    const base = createInitialState();
    stateCache = {
      ...base,
      ...parsed,
      settings: mergeSettings(base.settings, parsed.settings),
      providers: syncProviders(parsed.providers, base.providers),
      models: syncDefaultModels(parsed.models || [])
    };
  } catch (e) {
    // Only a missing file means a fresh install. If the file exists but cannot be read, keep a copy before starting over.
    if (e && e.code !== 'ENOENT') { try { await fs.copyFile(STATE_PATH, STATE_PATH + '.corrupt-' + Date.now()); } catch {} }
    stateCache = createInitialState();
    await saveState();
  }
  return stateCache;
}

let saveChain = Promise.resolve();
// Saves run one at a time and write to a temp file first, so a crash or two quick saves never leave a half-written state.
export function saveState() {
  saveChain = saveChain.then(async () => {
    if (!stateCache) return;
    await fs.mkdir(DATA_DIR, { recursive: true });
    const dataKey = await loadDataKey();
    const tmp = STATE_PATH + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(mapSecrets(stateCache, (v) => encryptSecret(v, dataKey)), null, 2), 'utf8');
    await fs.rename(tmp, STATE_PATH);
  }).catch((err) => { console.error('saveState failed:', err && err.message); });
  return saveChain;
}

export async function getSupabaseClients() {
  const st = await getState();
  const url = st.settings.supabaseUrl;
  const pubKey = st.settings.supabasePublishableKey;
  const srvKey = st.settings.supabaseServiceRoleKey;
  return {
    publicClient: url && pubKey ? createClient(url, pubKey) : null,
    adminClient: url && srvKey ? createClient(url, srvKey) : null,
    url,
    pubKey
  };
}

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(key, 'hex'), Buffer.from(derived, 'hex'));
}

export function todayUtcKey() {
  return new Date().toISOString().slice(0, 10);
}

export function getFreePool(user) {
  const today = todayUtcKey();
  const used = Number(user?.dailyFreePool?.[today] || 0);
  const limit = freePoolLimit(user?.plan);
  return { used, limit, remaining: Math.max(0, limit - used) };
}

// Kept for older callers: free usage is now one shared pool, not per model.
export function getFreeUsageForModel(user) {
  return getFreePool(user);
}

export function sanitizeUser(user) {
  if (!user) return null;
  const today = todayUtcKey();
  const spendCap = Number(user.spendCapUsd || 0);
  const cycleSpend = Number(user.currentCycleSpendUsd || 0);
  const planUsagePercent = spendCap > 0 ? Math.min(100, Math.round((cycleSpend / spendCap) * 1000) / 10) : 0;
  const pool = getFreePool(user);
  const freeUsageByModel = {};
  for (const m of DEFAULT_MODELS) {
    if (isFreeForPlan(m, user.plan)) freeUsageByModel[m.slug] = pool;
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    emailVerified: user.emailVerified,
    authProvider: user.authProvider,
    plan: user.plan,
    subscriptionPriceUsd: Number(user.subscriptionPriceUsd || 0),
    planUsagePercent,
    planLimitReached: spendCap > 0 && cycleSpend >= spendCap,
    creditBalanceUsd: Number(Number(user.creditBalanceUsd || 0).toFixed(4)),
    freeUsageByModel,
    freeUsedToday: pool.used,
    freeLimitDaily: pool.limit,
    freeRemainingToday: pool.remaining,
    todayUtc: today,
    createdAt: user.createdAt
  };
}

export async function ensureAdminUser(email, name = 'Abli Code Admin') {
  const st = await getState();
  const clean = email.trim().toLowerCase();
  let user = st.users.find((u) => u.email === clean);
  if (!user) {
    user = {
      id: crypto.randomUUID(),
      email: clean,
      name,
      passwordHash: null,
      role: clean === st.settings.adminEmail.toLowerCase() ? 'admin' : 'user',
      emailVerified: true,
      authProvider: 'email',
      plan: 'max',
      subscriptionPriceUsd: 100,
      spendCapUsd: 150,
      currentCycleSpendUsd: 0,
      creditBalanceUsd: 25,
      dailyFreeTokens: {},
      dailyFreeTokensByModel: {},
      createdAt: new Date().toISOString()
    };
    st.users.push(user);
    await saveState();
  }
  return user;
}

export async function createSession(userId) {
  const st = await getState();
  const token = crypto.randomBytes(32).toString('hex');
  st.sessions.push({
    token,
    userId,
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 30
  });
  if (st.sessions.length > 500) st.sessions = st.sessions.slice(-300);
  await saveState();
  return token;
}

export async function getUserByToken(token) {
  if (!token) return null;
  const st = await getState();
  const session = st.sessions.find((s) => s.token === token && s.expiresAt > Date.now());
  if (!session) return null;
  if (session.expiresAt - Date.now() < 1000 * 60 * 60 * 24 * 20) {
    session.expiresAt = Date.now() + 1000 * 60 * 60 * 24 * 30;
    void saveState();
  }
  return st.users.find((u) => u.id === session.userId) || null;
}

export function checkQuota(user, model) {
  if (!user) {
    return { allowed: false, code: 'AUTH_REQUIRED', message: 'Sign in to start coding with Abli Code.' };
  }
  if (!model) {
    return { allowed: false, code: 'MODEL_NOT_FOUND', message: 'Selected model not found.' };
  }

  if (isFreeForPlan(model, user.plan)) {
    const pool = getFreePool(user);
    if (pool.remaining > 0) return { allowed: true };
    if (model.tier === 'free') {
      return {
        allowed: false,
        code: 'FREE_DAILY_LIMIT_REACHED',
        message: 'You have used all ' + pool.limit.toLocaleString() + ' free tokens for today. They reset at 00:00 UTC. Add credits or a paid plan to keep going.'
      };
    }
  }

  // Paid / cheap / flagship model: requires active paid plan OR positive top-up credits
  // Internal 150% spend cap is enforced silently without disclosing the multiplier
  const remainingCap = Math.max(0, Number(user.spendCapUsd || 0) - Number(user.currentCycleSpendUsd || 0));
  const credits = Math.max(0, Number(user.creditBalanceUsd || 0));

  if (user.plan === 'free' && credits <= 0) {
    return {
      allowed: false,
      code: 'UPGRADE_REQUIRED',
      message: `${model.name} requires a Plus, Pro, or Max plan, or available credit top-ups.`
    };
  }

  if (remainingCap <= 0 && credits <= 0) {
    return {
      allowed: false,
      code: 'PLAN_LIMIT_REACHED',
      message: `You have reached your monthly usage limit on the ${user.plan.toUpperCase()} plan. Top up credits or upgrade your plan to keep going.`
    };
  }

  return { allowed: true };
}

export async function recordUsage(userId, model, promptTokens, completionTokens, meta = {}) {
  const st = await getState();
  const user = st.users.find((u) => u.id === userId);
  if (!user) return null;

  // Provider-reported counts must be real, non-negative numbers or they would corrupt quotas and billing.
  const safeNum = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Math.min(Math.floor(Number(n)), 50000000) : 0);
  promptTokens = safeNum(promptTokens);
  completionTokens = safeNum(completionTokens);
  const totalTokens = promptTokens + completionTokens;
  const today = todayUtcKey();
  let billedUsd = 0;
  let billingSource = 'free_daily';

  const poolBefore = getFreePool(user);
  const useFree = isFreeForPlan(model, user.plan) && poolBefore.remaining > 0;
  let uncollectedUsd = 0;
  // Charges a dollar amount to the plan allowance first, then to top-up credits.
  const charge = (usd) => {
    const remainingCap = Math.max(0, Number(user.spendCapUsd || 0) - Number(user.currentCycleSpendUsd || 0));
    if (remainingCap >= usd) {
      user.currentCycleSpendUsd = Number((Number(user.currentCycleSpendUsd || 0) + usd).toFixed(6));
      return 'subscription';
    }
    const overflow = usd - remainingCap;
    const credits = Math.max(0, Number(user.creditBalanceUsd || 0));
    user.currentCycleSpendUsd = Number(user.spendCapUsd || 0);
    user.creditBalanceUsd = Number(Math.max(0, credits - overflow).toFixed(6));
    // Whatever the allowance and credits could not cover is written down, and the next request is blocked.
    uncollectedUsd = Number(Math.max(0, overflow - credits).toFixed(6));
    return 'topup_credits';
  };
  if (useFree) {
    user.dailyFreePool = user.dailyFreePool || {};
    const units = Math.ceil(totalTokens * poolWeight(model));
    const fromPool = Math.min(units, poolBefore.remaining);
    user.dailyFreePool[today] = Math.min(poolBefore.limit, poolBefore.used + fromPool);
    for (const k of Object.keys(user.dailyFreePool)) if (k !== today) delete user.dailyFreePool[k];
    if (units > fromPool && units > 0) {
      // This request was bigger than what was left in today's pool, so the excess is billed at the normal price.
      const share = (units - fromPool) / units;
      billedUsd = calculateCostUsd(model, Math.round(promptTokens * share), Math.round(completionTokens * share));
      if (billedUsd > 0) billingSource = charge(billedUsd);
    }
  } else {
    billedUsd = calculateCostUsd(model, promptTokens, completionTokens);
    billingSource = charge(billedUsd);
  }

  st.usageLedger.unshift({
    id: crypto.randomUUID(),
    userId,
    modelSlug: model.slug,
    promptTokens,
    completionTokens,
    totalTokens,
    billedUsd,
    uncollectedUsd,
    via: meta.via === 'api' ? 'api' : 'app',
    keyId: meta.keyId || null,
    billingSource,
    createdAt: new Date().toISOString()
  });
  if (st.usageLedger.length > 500) st.usageLedger = st.usageLedger.slice(0, 500);

  await saveState();
  return sanitizeUser(user);
}

export async function applySubscription(userId, planId, extra = {}) {
  const st = await getState();
  const plan = PLANS[planId];
  if (!plan) throw new Error('Invalid plan');
  const user = st.users.find((u) => u.id === userId);
  if (!user) throw new Error('User not found');

  const wasPaid = user.plan !== 'free' && Number(user.subscriptionPriceUsd || 0) > 0;
  user.plan = plan.id;
  user.subscriptionPriceUsd = plan.priceUsd;
  // The cap comes from the plan table (the profit model). It is never shown to users.
  user.spendCapUsd = plan.spendCapUsd;
  // Moving between paid plans keeps the usage so far, so switching cannot be used to reset the meter.
  if (!wasPaid || plan.priceUsd === 0) {
    user.currentCycleSpendUsd = 0;
    user.cycleStartedAt = Date.now();
  }

  st.transactions.unshift({
    id: crypto.randomUUID(),
    userId,
    kind: 'subscription',
    itemName: `${plan.name} Plan`,
    amountUsd: plan.priceUsd,
    spendCapGrantedUsd: user.spendCapUsd,
    creditsGrantedUsd: 0,
    stripeSessionId: extra.stripeSessionId || null,
    createdAt: new Date().toISOString()
  });

  await saveState();
  return sanitizeUser(user);
}

export async function applyTopUp(userId, amountUsd, extra = {}) {
  const st = await getState();
  const amt = Number(amountUsd);
  if (!Number.isFinite(amt) || amt <= 0) throw new Error('Invalid top-up amount');
  const user = st.users.find((u) => u.id === userId);
  if (!user) throw new Error('User not found');

  user.creditBalanceUsd = Number((Number(user.creditBalanceUsd || 0) + amt).toFixed(6));
  st.transactions.unshift({
    id: crypto.randomUUID(),
    userId,
    kind: 'topup',
    itemName: `Credit Top-Up +$${amt.toFixed(2)}`,
    amountUsd: amt,
    spendCapGrantedUsd: 0,
    creditsGrantedUsd: amt,
    stripeSessionId: extra.stripeSessionId || null,
    createdAt: new Date().toISOString()
  });

  await saveState();
  return sanitizeUser(user);
}

// ---------------- API keys
// Keys are shown once. Only a hash is stored, so a leaked state file cannot be used to call the API.
const API_KEY_LIMIT = 10;
function hashApiKey(key) { return crypto.createHash('sha256').update(String(key)).digest('hex'); }
function publicApiKey(k) { return { id: k.id, name: k.name, prefix: k.prefix, last4: k.last4, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt || 0 }; }

export async function createApiKey(userId, name) {
  const st = await getState();
  st.apiKeys = st.apiKeys || [];
  if (st.apiKeys.filter((k) => k.userId === userId && !k.revokedAt).length >= API_KEY_LIMIT) {
    throw new Error('You can have up to ' + API_KEY_LIMIT + ' keys. Revoke one first.');
  }
  const secret = 'abli_sk_' + crypto.randomBytes(24).toString('base64url');
  const rec = {
    id: crypto.randomUUID(),
    userId,
    name: String(name || '').trim().slice(0, 60) || 'Untitled key',
    prefix: secret.slice(0, 12),
    last4: secret.slice(-4),
    hash: hashApiKey(secret),
    createdAt: Date.now(),
    lastUsedAt: 0,
    revokedAt: 0
  };
  st.apiKeys.push(rec);
  await saveState();
  return { key: secret, record: publicApiKey(rec) };
}

export async function listApiKeys(userId) {
  const st = await getState();
  return (st.apiKeys || []).filter((k) => k.userId === userId && !k.revokedAt).map(publicApiKey);
}

export async function revokeApiKey(userId, id) {
  const st = await getState();
  const k = (st.apiKeys || []).find((x) => x.id === id && x.userId === userId && !x.revokedAt);
  if (!k) return false;
  k.revokedAt = Date.now();
  await saveState();
  return true;
}

export async function getUserByApiKey(key) {
  if (!key || !String(key).startsWith('abli_sk_')) return null;
  const st = await getState();
  const h = hashApiKey(key);
  const rec = (st.apiKeys || []).find((k) => !k.revokedAt && k.hash === h);
  if (!rec) return null;
  const user = st.users.find((u) => u.id === rec.userId);
  if (!user) return null;
  if (Date.now() - (rec.lastUsedAt || 0) > 60000) {
    rec.lastUsedAt = Date.now();
    void saveState();
  }
  return { user, keyId: rec.id };
}

export async function recentUsage(userId, limit = 50) {
  const st = await getState();
  return st.usageLedger
    .filter((e) => e.userId === userId)
    .slice(0, limit)
    .map((e) => ({ id: e.id, modelSlug: e.modelSlug, promptTokens: e.promptTokens, completionTokens: e.completionTokens, totalTokens: e.totalTokens, via: e.via || 'app', createdAt: e.createdAt }));
}

// ---------------- Hard stop
// A request may only cost what the user can still pay. Before it runs we work out how many tokens the reply can have,
// hold that money while it runs (so parallel requests cannot spend the same dollars twice), and cap the model at it.
const MAX_COMPLETION_CAP = 8192;
const MIN_USEFUL_COMPLETION = 64;
const heldBudget = new Map();

export function planBudget(user, model, promptTokens = 0) {
  const held = heldBudget.get(user.id) || { usd: 0, units: 0 };
  const w = poolWeight(model);
  const prompt = Math.max(0, Math.floor(Number(promptTokens) || 0));
  if (isFreeForPlan(model, user.plan)) {
    const pool = getFreePool(user);
    const room = Math.floor((pool.remaining - held.units) / w) - prompt;
    if (room >= MIN_USEFUL_COMPLETION) {
      const maxCompletion = Math.min(MAX_COMPLETION_CAP, room);
      return { ok: true, maxCompletion, reserve: { usd: 0, units: Math.ceil((prompt + maxCompletion) * w) } };
    }
    if (model.tier === 'free') {
      return { ok: false, status: 402, code: 'FREE_DAILY_LIMIT_REACHED', message: 'You have used all of today\'s free tokens, or this message is longer than what is left. They reset at 00:00 UTC. Add credits or a paid plan to keep going.' };
    }
    // Max plan with a nearly empty pool: the rest is paid for below.
  }
  const cap = Math.max(0, Number(user.spendCapUsd || 0) - Number(user.currentCycleSpendUsd || 0));
  const credits = Math.max(0, Number(user.creditBalanceUsd || 0));
  const budgetUsd = cap + credits - held.usd;
  const outPerToken = calculateCostUsd(model, 0, 1000000) / 1000000;
  const promptCost = calculateCostUsd(model, prompt, 0);
  const left = budgetUsd - promptCost;
  const room = outPerToken > 0 ? Math.floor(left / outPerToken) : MAX_COMPLETION_CAP;
  if (budgetUsd <= 0 || left <= 0 || room < MIN_USEFUL_COMPLETION) {
    return { ok: false, status: 402, code: 'PLAN_LIMIT_REACHED', message: 'You have reached your usage limit on the ' + String(user.plan || 'free').toUpperCase() + ' plan, or this message is bigger than what is left. Top up credits or upgrade your plan to keep going.' };
  }
  const maxCompletion = Math.min(MAX_COMPLETION_CAP, room);
  return { ok: true, maxCompletion, reserve: { usd: promptCost + maxCompletion * outPerToken, units: 0 } };
}

export function holdBudget(userId, r) {
  const cur = heldBudget.get(userId) || { usd: 0, units: 0 };
  heldBudget.set(userId, { usd: cur.usd + r.usd, units: cur.units + r.units });
}

export function releaseBudget(userId, r) {
  const cur = heldBudget.get(userId);
  if (!cur) return;
  const next = { usd: Math.max(0, cur.usd - r.usd), units: Math.max(0, cur.units - r.units) };
  if (next.usd < 1e-9 && next.units < 1) heldBudget.delete(userId); else heldBudget.set(userId, next);
}

// ---------------- Refunds
// Plans: within 48 hours, while less than a tenth of the allowance is used. Credits: within 14 days, while all of them are unspent.
const REFUND_PLAN_MS = 48 * 60 * 60 * 1000;
const REFUND_CREDITS_MS = 14 * 24 * 60 * 60 * 1000;

export function refundEligibility(user, tx, latestPlanTxId) {
  if (tx.refundedAt) return { eligible: false, reason: 'Refunded.' };
  if (!tx.stripeSessionId) return { eligible: false, reason: 'This payment cannot be refunded here. Contact support.' };
  const age = Date.now() - new Date(tx.createdAt).getTime();
  if (tx.kind === 'subscription') {
    if (tx.id !== latestPlanTxId) return { eligible: false, reason: 'Only your latest plan payment can be refunded.' };
    if (user.plan === 'free') return { eligible: false, reason: 'Your plan is already Free.' };
    if (age > REFUND_PLAN_MS) return { eligible: false, reason: 'Plan refunds are open for 48 hours after paying.' };
    const cap = Number(user.spendCapUsd || 0);
    if (cap > 0 && Number(user.currentCycleSpendUsd || 0) > cap * 0.1) return { eligible: false, reason: 'More than 10 percent of the plan allowance is used.' };
    return { eligible: true, reason: 'Refunds the payment and moves you to the Free plan.' };
  }
  if (tx.kind === 'topup') {
    if (age > REFUND_CREDITS_MS) return { eligible: false, reason: 'Credit refunds are open for 14 days after paying.' };
    if (Number(user.creditBalanceUsd || 0) + 0.000001 < Number(tx.creditsGrantedUsd || 0)) return { eligible: false, reason: 'Some of these credits are already used.' };
    return { eligible: true, reason: 'Refunds the credits you bought. The service fee is not returned.' };
  }
  return { eligible: false, reason: '' };
}

export async function listRefundable(userId) {
  const st = await getState();
  const user = st.users.find((u) => u.id === userId);
  if (!user) return [];
  const mine = st.transactions.filter((t) => t.userId === userId && (t.kind === 'subscription' || t.kind === 'topup') && t.stripeSessionId);
  const latestPlan = mine.find((t) => t.kind === 'subscription');
  return mine.slice(0, 6).map((t) => ({ id: t.id, kind: t.kind, itemName: t.itemName, amountUsd: t.amountUsd, createdAt: t.createdAt, ...refundEligibility(user, t, latestPlan && latestPlan.id) }));
}

export async function completeRefund(userId, txId, info) {
  const st = await getState();
  const user = st.users.find((u) => u.id === userId);
  const tx = st.transactions.find((t) => t.id === txId && t.userId === userId);
  if (!user || !tx) throw new Error('Payment not found');
  if (tx.refundedAt) return sanitizeUser(user);
  tx.refundedAt = new Date().toISOString();
  tx.refundId = info.id;
  if (tx.kind === 'topup') user.creditBalanceUsd = Number(Math.max(0, Number(user.creditBalanceUsd || 0) - Number(tx.creditsGrantedUsd || 0)).toFixed(6));
  st.transactions.unshift({
    id: crypto.randomUUID(),
    userId,
    kind: 'refund',
    itemName: 'Refund: ' + tx.itemName,
    amountUsd: -Number(info.amountUsd || 0),
    spendCapGrantedUsd: 0,
    creditsGrantedUsd: tx.kind === 'topup' ? -Number(tx.creditsGrantedUsd || 0) : 0,
    stripeSessionId: null,
    createdAt: new Date().toISOString()
  });
  await saveState();
  return sanitizeUser(user);
}
