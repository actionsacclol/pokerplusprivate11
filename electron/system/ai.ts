/**
 * The AI layer — deliberately tiny, and deliberately off the hot path.
 *
 * The old build asked GPT-4o "what should I do in this poker hand?" on every
 * decision: 2-4 seconds and a couple of cents a hand, for an answer with no
 * arithmetic behind it. Here the maths is local and exact, and the model is
 * used for the one thing it is genuinely better at than the local engine:
 * turning a finished decision into a sentence a human can argue with, on
 * demand, when the user presses "Why?".
 *
 * It is not required. With the provider set to "none" the app is fully
 * offline, and the reasoning lines the engine already produces stand on their
 * own — they are what the model is handed anyway.
 *
 * Both Anthropic and OpenAI are supported because the machine this replaces
 * already had a funded OpenAI key; Claude is the default for the vision step.
 */

import type { AiProvider, AppSettings, SerialisedDecision } from '@shared/types';
import { logger } from './logger';

const ANTHROPIC_MODEL = 'claude-opus-5';
const OPENAI_MODEL = 'gpt-4o';

export interface AiResult<T> {
  ok: boolean;
  message: string;
  data?: T;
}

function keyFor(settings: AppSettings): { provider: AiProvider; key: string } {
  if (settings.aiProvider === 'anthropic') return { provider: 'anthropic', key: settings.anthropicApiKey.trim() };
  if (settings.aiProvider === 'openai') return { provider: 'openai', key: settings.openaiApiKey.trim() };
  return { provider: 'none', key: '' };
}

export function isConfigured(settings: AppSettings): boolean {
  const { provider, key } = keyFor(settings);
  return provider !== 'none' && key.length > 0;
}

/**
 * The system prompt for the "Why?" button.
 *
 * The model is not being asked what to do — that is already decided, exactly,
 * by the local engine, and a second opinion arriving three seconds later is
 * worse than none. It is being asked to say the arithmetic out loud, so the
 * numbers on the HUD become something a player can agree or disagree with.
 *
 * Hence the constraint against contradicting the action: a model that hedges
 * turns a decision into a debate at the moment there is least time for one.
 * Disagreement worth having belongs in the hand history afterwards.
 */
const EXPLAIN_SYSTEM = `You are explaining one no-limit hold'em decision that has already been made by a solver. You are not re-deciding it.

You will be given the exact numbers the solver used: the hand, the board, the pot and price, the equity against the opponent's estimated range, the equity needed to continue, and the action it chose.

Write two or three short sentences, in plain English, that explain WHY that action follows from those numbers. Lead with the single fact that decides it — usually the gap between the equity held and the equity required. Name the hand and the board texture the way a player would talk about them.

Rules:
- Do not contradict, hedge on, or second-guess the chosen action. It is the answer; you are giving the reasoning.
- Do not invent numbers. Use only the values provided.
- No preamble, no headings, no bullet points, no restating the question.
- Do not mention that you are an AI, a model, or that a solver was involved.`;

export async function explain(settings: AppSettings, decision: SerialisedDecision): Promise<AiResult<string>> {
  const { provider, key } = keyFor(settings);
  if (provider === 'none' || !key) {
    return { ok: false, message: 'No AI provider is configured — the reasoning lines below are the local engine\'s.' };
  }

  const facts = [
    `Street: ${decision.street}`,
    `Hero: ${decision.heroCards.join(' ')}${decision.boardCards.length ? ` on ${decision.boardCards.join(' ')}` : ''}`,
    `Hand: ${decision.handLabel}`,
    `Pot: ${decision.potBB.toFixed(1)}bb, to call ${decision.toCallBB.toFixed(1)}bb, stack ${decision.stackBB.toFixed(1)}bb, SPR ${decision.spr.toFixed(1)}`,
    `Equity vs their range (${(decision.villainRangePercent * 100).toFixed(0)}% of hands): ${(decision.equity * 100).toFixed(1)}%`,
    `Equity required to continue: ${(decision.requiredEquity * 100).toFixed(1)}%`,
    `Outs: ${decision.outs}`,
    `Solver action: ${decision.action}${decision.sizeBB > 0 ? ` ${decision.sizeBB}bb` : ''} (EV ${decision.ev >= 0 ? '+' : ''}${decision.ev.toFixed(2)}bb)`,
    `Engine notes: ${decision.reasons.join(' ')}`,
  ].join('\n');

  try {
    return provider === 'anthropic' ? await anthropicText(key, EXPLAIN_SYSTEM, facts) : await openaiText(key, EXPLAIN_SYSTEM, facts);
  } catch (err) {
    logger.warn(`[ai] explain failed: ${(err as Error).message}`);
    return { ok: false, message: `Explanation failed: ${(err as Error).message}` };
  }
}

// ── Anthropic ─────────────────────────────────────────────────────────────
//
// Server-side refusal fallbacks are intentionally not enabled here. Both calls
// are optional conveniences that already degrade to a local path, and a
// "read these playing cards" prompt has no plausible refusal route — so the
// simpler request shape is worth more than the rescue. `stop_reason` is still
// checked before the content is read, because indexing content[0] on a refusal
// throws.

/* eslint-disable @typescript-eslint/no-explicit-any */
function anthropicClient(key: string): any {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const Anthropic = require('@anthropic-ai/sdk');
  const Ctor = Anthropic.default ?? Anthropic;
  return new Ctor({ apiKey: key });
}

function firstText(response: any): string {
  for (const block of response?.content ?? []) {
    if (block?.type === 'text' && typeof block.text === 'string') return block.text;
  }
  return '';
}

async function anthropicVision(
  key: string,
  prompt: string,
  pngBase64: string,
  schema: unknown,
): Promise<AiResult<string>> {
  const client = anthropicClient(key);
  const response = await client.messages.create({
    model: ANTHROPIC_MODEL,
    max_tokens: 2048,
    // Low effort: this is a short perception task, and the extra thinking that
    // higher effort buys is latency the calibration flow does not need.
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: pngBase64 } },
          { type: 'text', text: prompt },
        ],
      },
    ],
  });

  if (response.stop_reason === 'refusal') {
    return { ok: false, message: 'The model declined that image. Type the cards in manually instead.' };
  }
  const text = firstText(response);
  if (!text) return { ok: false, message: 'The model returned an empty response.' };
  return { ok: true, message: '', data: text };
}

async function anthropicText(key: string, system: string, user: string): Promise<AiResult<string>> {
  const client = anthropicClient(key);
  const response = await client.messages.create({
    model: ANTHROPIC_MODEL,
    max_tokens: 2048,
    system,
    output_config: { effort: 'low' },
    messages: [{ role: 'user', content: user }],
  });
  if (response.stop_reason === 'refusal') {
    return { ok: false, message: 'The model declined to answer that one.' };
  }
  const text = firstText(response).trim();
  if (!text) return { ok: false, message: 'The model returned an empty response.' };
  return { ok: true, message: '', data: text };
}

// ── OpenAI ────────────────────────────────────────────────────────────────
// Plain fetch rather than a second SDK: two endpoints do not justify another
// dependency in the installer.

async function openaiChat(key: string, body: Record<string, unknown>): Promise<AiResult<string>> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    return { ok: false, message: `OpenAI returned ${res.status}. ${detail.slice(0, 200)}` };
  }
  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = json.choices?.[0]?.message?.content?.trim() ?? '';
  if (!text) return { ok: false, message: 'OpenAI returned an empty response.' };
  return { ok: true, message: '', data: text };
}

async function openaiVision(key: string, prompt: string, pngBase64: string): Promise<AiResult<string>> {
  return openaiChat(key, {
    model: OPENAI_MODEL,
    max_tokens: 300,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: `${prompt}\n\nReply with JSON: {"cards": ["As", ...], "confident": true|false}` },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${pngBase64}`, detail: 'high' } },
        ],
      },
    ],
  });
}

async function openaiText(key: string, system: string, user: string): Promise<AiResult<string>> {
  return openaiChat(key, {
    model: OPENAI_MODEL,
    max_tokens: 300,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  });
}

/** Cheap round-trip so Settings can verify a key without burning a real call. */
export async function testKey(settings: AppSettings): Promise<AiResult<string>> {
  const { provider, key } = keyFor(settings);
  if (provider === 'none') return { ok: false, message: 'AI features are turned off.' };
  if (!key) return { ok: false, message: 'No API key entered for the selected provider.' };

  try {
    if (provider === 'anthropic') {
      const client = anthropicClient(key);
      const r = await client.messages.create({
        model: ANTHROPIC_MODEL,
        max_tokens: 1024,
        output_config: { effort: 'low' },
        messages: [{ role: 'user', content: 'Reply with the single word: ready' }],
      });
      return { ok: true, message: `Anthropic key works (${firstText(r).trim().slice(0, 20) || 'ok'}).` };
    }
    const r = await openaiChat(key, {
      model: OPENAI_MODEL,
      max_tokens: 5,
      messages: [{ role: 'user', content: 'Reply with the single word: ready' }],
    });
    return r.ok ? { ok: true, message: 'OpenAI key works.' } : r;
  } catch (err) {
    return { ok: false, message: `Key test failed: ${(err as Error).message}` };
  }
}
