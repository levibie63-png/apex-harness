// Auto-Pilot Brain Router: classifies tasks and routes across plans, APIs, free tiers, and local models
// while protecting subscription quotas and explaining every choice in plain English.
import type { Brain, Mode, Provider, RouteDecision, RouterPolicy, TaskTier } from './types.ts';

export const AUTO_PROVIDER_ID = 'auto';
export const AUTO_BRAIN: Brain = { provider: AUTO_PROVIDER_ID, model: 'auto-pilot' };
export const isAutoBrain = (b?: Brain) => b?.provider === AUTO_PROVIDER_ID;

export interface RouterCandidate {
  brain: Brain;
  provider: Provider;
  /** True for local servers (Ollama, LM Studio, etc.) or explicit :free / guarded free-tier models. */
  free?: boolean;
  /** Highest known usage-window percentage (0–100) for rate-limited plans. */
  usedPercent?: number;
  /** True when the provider is currently rate-limited. */
  limited?: boolean;
}

const COMPLEX_RE = /\b(architect|architecture|refactor|migrate|security\s+audit|threat\s+model|concurrency|race\s+condition|deadlock|performance\s+profil|multi-?step|system\s+design|full\s+stack|root\s+cause|debug\s+complex|rewrite)\b/i;
const CODING_RE = /\b(code|bug|fix|test|build|component|function|class|api|endpoint|database|sql|typescript|javascript|python|rust|html|css|react|electron|script|file|folder|install|deploy|compile|error|stack\s*trace|game|app|website)\b/i;
const CREATIVE_RE = /\b(story|novel|poem|dialogue|screenplay|worldbuild|essay|blog\s+post|copywriting|tagline|slogan|character|plot|rewrite\s+in\s+a\s+.+\s+tone|brainstorm\s+names)\b/i;
const SIMPLE_RE = /^(what\s+is|who\s+is|define|explain\s+briefly|translate|summarize|convert|format|rename|typo|fix\s+typo|hello|hi|thanks|thank\s+you)\b/i;

/** Deterministic task classifier: never calls a model or adds latency. */
export function classifyTask(o: { text: string; images?: number; files?: number; mode?: Mode }): TaskTier {
  const text = o.text.trim();
  if ((o.images ?? 0) > 0) return 'vision';
  if (COMPLEX_RE.test(text) || text.length > 900 || (o.files ?? 0) >= 3) return 'complex';
  if (CREATIVE_RE.test(text) && !CODING_RE.test(text)) return 'creative';
  if (CODING_RE.test(text) || /```|\/(build-and-check|fix-until-green|fix)\b/.test(text) || (o.files ?? 0) > 0) return 'coding';
  if (SIMPLE_RE.test(text) || (text.length < 140 && o.mode === 'plan')) return 'simple';
  return text.length < 180 ? 'simple' : 'coding';
}

const isFastModel = (id: string) => /haiku|mini|flash|small|nano|lite|8b|7b|4b|3b|2b|1b|instant|fast|helium|hydrogen/i.test(id);
const isStrongModel = (id: string) => /opus|sonnet|gpt-?5|o3|o4|codex|pro|max|70b|72b|120b|405b|r1|reasoning|neon|claude-4/i.test(id);
const isFreeModel = (c: RouterCandidate) => !!c.free || c.provider.kind === 'local' || /:free$/i.test(c.brain.model);
const isVisionSafe = (c: RouterCandidate) => !/^(koboldcpp|gpt4all)$/.test(c.provider.id);

function scoreCandidate(c: RouterCandidate, tier: TaskTier, policy: RouterPolicy, quotaGuard: number): number {
  if (c.limited) return -10_000;
  let score = 50;
  const free = isFreeModel(c), fast = isFastModel(c.brain.model), strong = isStrongModel(c.brain.model);
  const plan = c.provider.kind === 'plan', local = c.provider.kind === 'local';
  const highQuota = (c.usedPercent ?? 0) >= quotaGuard;

  // Task capability fit
  if (tier === 'complex') {
    if (strong || plan) score += 35;
    if (local && fast) score -= 20;
  } else if (tier === 'coding') {
    if (plan || strong) score += 25;
    if (c.provider.id === 'chatgpt-plan' || c.provider.id === 'claude-plan') score += 8;
  } else if (tier === 'creative') {
    if (c.provider.id === 'claude-plan' || c.provider.id === 'anthropic') score += 18;
    if (strong) score += 12;
  } else if (tier === 'vision') {
    if (isVisionSafe(c)) score += 20;
    if (plan || c.provider.id === 'openai' || c.provider.id === 'anthropic' || c.provider.id === 'google') score += 15;
  } else {
    // Simple task: favor speed and cost savings
    if (fast) score += 18;
    if (free) score += 15;
  }

  // Policy bias
  if (policy === 'quality') {
    if (strong || plan) score += 30;
    if (free && !strong) score -= 12;
  } else if (policy === 'frugal') {
    if (free) score += 45;
    else if (fast) score += 20;
    if (plan && tier !== 'complex') score -= 10;
  } else {
    // balanced
    if (tier === 'simple' && free) score += 25;
    if (tier === 'simple' && fast) score += 12;
    if ((tier === 'complex' || tier === 'coding') && (strong || plan)) score += 15;
  }

  // Quota guard: preserve near-exhausted plans for complex turns
  if (highQuota) {
    score -= tier === 'complex' ? 12 : 42;
  }

  return score;
}

/** Pick the strongest candidate for this turn and explain why in plain English. */
export function chooseBrain(o: {
  text: string; images?: number; files?: number; mode?: Mode;
  policy: RouterPolicy; quotaGuard: number;
  candidates: RouterCandidate[]; fallback: Brain;
}): RouteDecision {
  const tier = classifyTask(o);
  const usable = o.candidates.filter(c => !c.limited && c.brain.provider && c.brain.model);
  if (!usable.length) {
    return { brain: o.fallback, tier, policy: o.policy, reason: 'Used your default brain because no other ready brains were available.' };
  }
  const ranked = [...usable].sort((a, b) => scoreCandidate(b, tier, o.policy, o.quotaGuard) - scoreCandidate(a, tier, o.policy, o.quotaGuard));
  const best = ranked[0];
  const free = isFreeModel(best), fast = isFastModel(best.brain.model);
  const hadPremium = usable.some(c => !isFreeModel(c) && (c.provider.kind === 'plan' || isStrongModel(c.brain.model)));
  const quotaShifted = usable.some(c => (c.usedPercent ?? 0) >= o.quotaGuard && c.brain.provider !== best.brain.provider);
  const savedQuota = hadPremium && (free || (tier === 'simple' && fast && best.provider.kind !== 'plan'));

  const tierWord: Record<TaskTier, string> = {
    simple: 'quick question', coding: 'coding task', complex: 'complex task', creative: 'writing task', vision: 'image task',
  };
  const why = quotaShifted && free
    ? `Auto-Pilot picked ${best.provider.name} for this ${tierWord[tier]} to protect your near-limit plan quota.`
    : savedQuota
      ? `Auto-Pilot picked ${best.provider.name} (${best.brain.model}) for this ${tierWord[tier]}, saving your main plan quota.`
      : o.policy === 'quality'
        ? `Auto-Pilot picked ${best.provider.name} (${best.brain.model}) for highest quality on this ${tierWord[tier]}.`
        : `Auto-Pilot matched ${best.provider.name} (${best.brain.model}) to this ${tierWord[tier]}.`;

  return { brain: best.brain, tier, policy: o.policy, reason: why, savedQuota };
}
