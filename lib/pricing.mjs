export const DAILY_FREE_TOKEN_LIMIT = 5_000_000;
// Free usage is one shared pool per user per day, counted across every free model.
export const FREE_POOL_DAILY = { free: 5_000_000, plus: 5_000_000, pro: 5_000_000, max: 25_000_000 };
export function freePoolLimit(plan) { return FREE_POOL_DAILY[plan] || FREE_POOL_DAILY.free; }
// Free-tier models are free for everyone. Models flagged maxFree are also free on the Max plan.
export function isFreeForPlan(model, plan) { return model?.tier === 'free' || (model?.maxFree === true && plan === 'max'); }
// Pool units used per real token. Costlier models drain the pool faster, so the daily cost stays bounded.
export function poolWeight(model) { return Number(model?.poolWeight || 1); }

export const PLANS = {
  free: {
    id: 'free', name: 'Free', priceUsd: 0, capMultiplier: 1, spendCapUsd: 0,
    badge: 'Starter',
    tagline: 'Chat with free models every day.',
    features: ['5M free tokens a day across the free models', 'Desktop app and web workspace', 'MCP servers and file tools', 'Add credits for Abli models']
  },
  plus: {
    id: 'plus', name: 'Plus', priceUsd: 20, capMultiplier: 0.7, spendCapUsd: 14,
    badge: 'Popular',
    tagline: 'Daily coding with fast abliterated models.',
    features: ['Everything in Free', 'Abli Flash and Abli Coder models', 'Switch plans anytime', 'Credit top-ups anytime']
  },
  pro: {
    id: 'pro', name: 'Pro', priceUsd: 50, capMultiplier: 0.8, spendCapUsd: 40,
    badge: 'Pro',
    tagline: 'Flagship abliterated models for serious daily work.',
    features: ['Everything in Plus', 'Flagship Abli Coder models', 'Multi-step agent runs', 'Credit top-ups anytime']
  },
  max: {
    id: 'max', name: 'Max', priceUsd: 100, capMultiplier: 0.75, spendCapUsd: 75,
    badge: 'Max',
    tagline: 'The biggest allowance, with more models free.',
    features: ['Everything in Pro', '25M free tokens a day', 'Abli Flash 5 and 5.1 included free', 'Priority support']
  }
};

// Credit top-ups: user pays credits + service fee. Fee = 5% of credits, minimum $0.80. Minimum top-up $5.
export const TOPUP_MIN_USD = 5;
export const TOPUP_FEE_PERCENT = 0.05;
export const TOPUP_FEE_MIN_USD = 0.8;

export function topUpQuote(creditsUsd) {
  const credits = Number(creditsUsd);
  if (!Number.isFinite(credits) || credits < TOPUP_MIN_USD) return null;
  const fee = Math.max(TOPUP_FEE_MIN_USD, Math.round(credits * TOPUP_FEE_PERCENT * 100) / 100);
  const total = Math.round((credits + fee) * 100) / 100;
  return { credits: Number(credits.toFixed(2)), fee: Number(fee.toFixed(2)), total };
}

export const TOPUP_PACKS = [5, 10, 25, 50, 100].map((amt) => {
  const q = topUpQuote(amt);
  return { id: `topup-${amt}`, label: `$${amt} credits`, amountUsd: amt, creditsUsd: amt, feeUsd: q.fee, totalUsd: q.total };
});

// Provider presets. Base URLs are from each provider's public docs.
export const PLATFORM_PRESETS = [
  { id: 'abliteratedllm', name: 'AbliteratedLLM', baseUrl: 'https://api.abliteratedllm.dev/v1' },
  { id: 'dagon', name: 'Dagon Inference', baseUrl: 'https://inference.dagon.so/v1' },
  { id: 'refuseless', name: 'Refuseless', baseUrl: 'https://api.refuseless.com/v1' },
  { id: 'nearai', name: 'NEAR AI Cloud', baseUrl: 'https://cloud-api.near.ai/v1' },
  { id: 'uplinkswitch', name: 'UplinkSwitch', baseUrl: 'https://api.uplinkswitch.com/v1' },
  { id: 'unst33r', name: 'UNST33R', baseUrl: 'https://api.unst33r.si/v1' },
  { id: 'lyber', name: 'Lyber', baseUrl: 'https://api.lyber.ai/v1' },
  { id: 'uncensoredllm', name: 'UncensoredLLM', baseUrl: 'https://api.uncensoredllm.ai/v1' },
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' },
  { id: 'featherless', name: 'Featherless AI', baseUrl: 'https://api.featherless.ai/v1' },
  { id: 'custom', name: 'Custom OpenAI-Compatible', baseUrl: '' }
];

// Prices are USD per 1M tokens from each provider's own price page, checked 2026-11-29. Each model sits on the cheapest host that serves it.
// Free and cheap models must stay at or under $1.50 per 1M output tokens.
export const DEFAULT_MODELS = [
  // Free: small, cheap stock models. Weak on purpose so paid plans stay worth it.
  { slug: 'minimax-m3.1-flash', name: 'Lite Mini', family: 'Lite', tier: 'free', speedBadge: 'Free / Basic', platform: 'refuseless', upstreamModelId: 'minimax-m3.1-flash', dailyFreeTokenLimit: 5000000, inputCostPer1M: 0.02, outputCostPer1M: 0.08, contextWindow: 1048576, description: 'Small, quick model for simple questions and light edits. Stock weights, so it keeps its own refusals.' },
  { slug: 'deepseek-v4.1-flash-fast', name: 'Lite Chat', family: 'Lite', tier: 'free', speedBadge: 'Free / Basic', platform: 'refuseless', upstreamModelId: 'deepseek-v4.1-flash-fast', dailyFreeTokenLimit: 5000000, inputCostPer1M: 0.01, outputCostPer1M: 0.08, contextWindow: 1048576, description: 'Lightweight model for everyday chat and small tasks. Stock weights, so it keeps its own refusals.' },
  // Cheap abliterated models (paid, at or under $1.50 per 1M output tokens).
  { maxFree: true, poolWeight: 5, slug: 'glm-5.3-flash-abliterated', name: 'Abli Flash 5', family: 'Abli Flash', tier: 'cheap', speedBadge: 'Cheap / Fast', platform: 'dagon', upstreamModelId: 'glm-5.3-flash-abliterated', dailyFreeTokenLimit: 0, inputCostPer1M: 0.086, outputCostPer1M: 0.301, contextWindow: 1048576, description: 'Fast abliterated model for quick edits and tool runs.' },
  { maxFree: true, poolWeight: 6, slug: 'deepseek-v4.1-flash-abliterated', name: 'Abli Flash 5.1', family: 'Abli Flash', tier: 'cheap', speedBadge: 'Cheap / Reasoning', platform: 'dagon', upstreamModelId: 'deepseek-v4.1-flash-abliterated', dailyFreeTokenLimit: 0, inputCostPer1M: 0.099, outputCostPer1M: 0.396, contextWindow: 1048576, description: 'Our smartest fast model: abliterated reasoning with quick turnaround.' },
  { slug: 'qwen3.8-27b-abliterated', name: 'Abli Coder 5', family: 'Abli Coder', tier: 'cheap', speedBadge: 'Cheap / Coding', platform: 'nearai', upstreamModelId: 'Qwen/Qwen3.8-27B-abliterated', dailyFreeTokenLimit: 0, inputCostPer1M: 0.04, outputCostPer1M: 1.35, contextWindow: 262144, description: 'Abliterated coding model for everyday work: edits, debugging, and tool use.' },
  // Flagships.
  { slug: 'glm-5.3-abliterated', name: 'Abli Coder 5.1', family: 'Abli Coder', tier: 'premium', speedBadge: 'Flagship / 1M', platform: 'abliteratedllm', upstreamModelId: 'glm-5.3-cyber-abliterated', dailyFreeTokenLimit: 0, inputCostPer1M: 0.9, outputCostPer1M: 1.8, contextWindow: 1048576, description: 'Stronger abliterated coding model for big refactors and long context. Text only.' },
  { slug: 'kimi-k3.1-pro-abliterated', name: 'Abli Coder 5.2', family: 'Abli Coder', tier: 'premium', speedBadge: 'Flagship / Preview', platform: 'abliteratedllm', upstreamModelId: 'kimi-k3.1-pro-abliterated', dailyFreeTokenLimit: 0, inputCostPer1M: 1.35, outputCostPer1M: 2.7, contextWindow: 1048576, description: 'Our strongest abliterated coding model, for hard agentic work.' },
  { vision: true, slug: 'muse-spark-open', name: 'Muse Spark Open', family: 'Muse Spark', tier: 'premium', speedBadge: 'Flagship / 1M', platform: 'abliteratedllm', upstreamModelId: 'muse-spark-open', dailyFreeTokenLimit: 0, inputCostPer1M: 1.125, outputCostPer1M: 3.825, contextWindow: 1048576, description: "Meta's open-weight coding and agent model. Built with Muse Spark Open. Stock weights, so it keeps Meta's own refusals." },
  { slug: 'deepseek-v4-pro-qwen3.5-9b-uncensored-heretic', name: 'Abli Flash 3', family: 'Abli Flash', tier: 'cheap', speedBadge: 'Cheap / Small', platform: 'uncensoredllm', upstreamModelId: 'deepseek-v4-pro-qwen3.5-9b-uncensored-heretic', dailyFreeTokenLimit: 0, inputCostPer1M: 1.12, outputCostPer1M: 1.12, contextWindow: 32768, description: 'Small, quick abliterated model for simple tasks and light edits.' }
];
export function estimateTokens(text = '') {
  return Math.max(1, Math.ceil(String(text).length / 4));
}

// What users pay on top of provider cost. Cheap models stay at or under $1.50 per 1M output tokens.
export const PRICE_MARKUP = { free: 1.1, cheap: 1.3, premium: 1.3 };
// Cheap and free models never sell above this per 1M output tokens, whatever the markup says.
export const CHEAP_OUTPUT_CEILING_USD = 1.5;

// Round up to a tenth of a cent per 1M tokens, so prices read cleanly and the margin is never rounded away.
const round4 = (n) => Math.ceil(n * 1000 - 1e-9) / 1000;

// Selling price per 1M tokens (provider cost plus markup).
export function sellPrices(model) {
  const mult = PRICE_MARKUP[model?.tier] || 1.3;
  const output = round4(Number(model?.outputCostPer1M || 0) * mult);
  const capped = model?.tier === 'cheap' || model?.tier === 'free' ? Math.min(output, CHEAP_OUTPUT_CEILING_USD) : output;
  return {
    input: round4(Number(model?.inputCostPer1M || 0) * mult),
    output: capped
  };
}

export function calculateCostUsd(model, promptTokens, completionTokens) {
  if (!model || model.tier === 'free') return 0;
  const price = sellPrices(model);
  const inCost = (promptTokens / 1_000_000) * price.input;
  const outCost = (completionTokens / 1_000_000) * price.output;
  return Number((inCost + outCost).toFixed(6));
}
