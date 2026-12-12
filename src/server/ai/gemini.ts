import 'server-only';

import { extractPartialAnalysis, parseAIResponse, parseGameStoryResponse } from '@/ai/parser';
import { annotatePieceGlyphs } from '@/ai/pieceLabels';
import { extractPositionFacts } from '@/ai/positionFacts';
import {
  buildFollowUpPrompt,
  buildGameStoryPrompt,
  buildMoveAnalysisPrompt,
  getSystemPrompt,
} from '@/ai/prompts';
import { CoachProviderError } from '@/server/ai/errors';
import type {
  AIAnalysisResponse,
  AnalysisRequestExtended,
  CoachEffort,
  CoachModel,
  GameStoryResponse,
  GeminiCoachModel,
  MoveNode,
} from '@/types/chess';

const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const MOVE_TIMEOUT_MS = 45_000;
const GAME_TIMEOUT_MS = 60_000;
const CRITICAL_EVAL_SWING_CP = 150;

export type GeminiThinkingLevel = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
export type MoveRoutedTier = 'fast' | 'critical' | 'deep';

export type MoveStreamEvent =
  | {
      type: 'delta';
      partial: Partial<AIAnalysisResponse>;
      routedTier: MoveRoutedTier;
      routedModel: CoachModel;
    }
  | {
      type: 'done';
      result: AIAnalysisResponse;
      routedTier: MoveRoutedTier;
      routedModel: CoachModel;
    };

export type FollowUpStreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; result: string };

export const GEMINI_MODEL_IDS: Record<GeminiCoachModel, string> = {
  'gemini-hydrogen': 'gemini-4-hydrogen',
  'gemini-neon': 'gemini-4-neon',
  'gemini-flash': 'gemini-3.8-flash',
  'gemini-flash-lite': 'gemini-3.5-flash-lite',
};

const GEMINI_THINKING_LEVELS: Record<CoachEffort, Exclude<GeminiThinkingLevel, 'MINIMAL'>> = {
  low: 'LOW',
  medium: 'MEDIUM',
  high: 'HIGH',
};

const MOVE_MAX_OUTPUT_TOKENS: Record<CoachEffort, number> = {
  low: 4096,
  medium: 6144,
  high: 8192,
};

const GAME_MAX_OUTPUT_TOKENS: Record<CoachEffort, number> = {
  low: 6144,
  medium: 8192,
  high: 12288,
};

const FOLLOWUP_MAX_OUTPUT_TOKENS: Record<CoachEffort, number> = {
  low: 2048,
  medium: 4096,
  high: 6144,
};

export const FAST_MOVE_ANALYSIS_JSON_SCHEMA = {
  type: 'object',
  properties: {
    quality: {
      type: 'string',
      enum: ['brilliant', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'],
    },
    shortSummary: { type: 'string' },
    warning: { type: ['string', 'null'] },
    coachAdvice: { type: 'string' },
    focusSquares: { type: 'array', items: { type: 'string' } },
    tags: { type: 'array', items: { type: 'string' } },
    botReplySan: { type: ['string', 'null'] },
    botReplyExplanation: { type: ['string', 'null'] },
  },
  required: [
    'quality',
    'shortSummary',
    'warning',
    'coachAdvice',
    'focusSquares',
    'tags',
    'botReplySan',
    'botReplyExplanation',
  ],
};

export const MOVE_ANALYSIS_JSON_SCHEMA = {
  type: 'object',
  properties: {
    quality: {
      type: 'string',
      enum: ['brilliant', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'],
    },
    shortSummary: { type: 'string' },
    fullExplanation: { type: 'string' },
    warning: { type: ['string', 'null'] },
    betterMove: { type: ['string', 'null'] },
    betterMoveExplanation: { type: ['string', 'null'] },
    strategicConcepts: { type: 'array', items: { type: 'string' } },
    coachAdvice: { type: 'string' },
    focusSquares: { type: 'array', items: { type: 'string' } },
    tags: { type: 'array', items: { type: 'string' } },
    botReplySan: { type: ['string', 'null'] },
    botReplyExplanation: { type: ['string', 'null'] },
  },
  required: [
    'quality',
    'shortSummary',
    'fullExplanation',
    'warning',
    'betterMove',
    'betterMoveExplanation',
    'strategicConcepts',
    'coachAdvice',
    'focusSquares',
    'tags',
    'botReplySan',
    'botReplyExplanation',
  ],
};

const GAME_STORY_JSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    phases: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          phase: { type: 'string', enum: ['opening', 'middlegame', 'endgame'] },
          summary: { type: 'string' },
          keyMoves: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                moveNumber: { type: 'integer' },
                san: { type: 'string' },
                explanation: { type: 'string' },
              },
              required: ['moveNumber', 'san', 'explanation'],
            },
          },
        },
        required: ['phase', 'summary', 'keyMoves'],
      },
    },
    overallAdvice: { type: 'string' },
    playerStrengths: { type: 'array', items: { type: 'string' } },
    playerWeaknesses: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'phases', 'overallAdvice', 'playerStrengths', 'playerWeaknesses'],
};

type GeminiResponse = {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: unknown;
        thought?: unknown;
      }>;
    };
    finishReason?: unknown;
  }>;
  error?: { message?: string };
};

export function isGeminiCoachModel(model: unknown): model is GeminiCoachModel {
  return (
    model === 'gemini-hydrogen' ||
    model === 'gemini-neon' ||
    model === 'gemini-flash' ||
    model === 'gemini-flash-lite'
  );
}

export function isCriticalMoveForRouting(req: AnalysisRequestExtended): boolean {
  if (
    req.evalBefore !== null &&
    req.evalAfter !== null &&
    Math.abs(req.evalAfter - req.evalBefore) >= CRITICAL_EVAL_SWING_CP
  ) {
    return true;
  }

  if (/[#=]/.test(req.lastMoveSan) || Boolean(req.botReplySan && /[#=]/.test(req.botReplySan))) {
    return true;
  }

  const facts = extractPositionFacts(req.afterBotFen ?? req.fen, req.playerColor);
  if (!facts) {
    return false;
  }

  return (
    facts.isCheckmate ||
    facts.playerAttackedPieces.some(
      (item) => item.includes('(undefended)') && !/\bpawn\b/i.test(item),
    )
  );
}

export function resolveFollowUpGeminiRoute(
  model: GeminiCoachModel,
  effort: CoachEffort,
): {
  model: GeminiCoachModel;
  thinkingLevel: Exclude<GeminiThinkingLevel, 'MINIMAL'>;
} {
  if ((model === 'gemini-hydrogen' || model === 'gemini-neon') && effort !== 'high') {
    return {
      model: 'gemini-flash',
      thinkingLevel: 'LOW',
    };
  }

  return {
    model,
    thinkingLevel: GEMINI_THINKING_LEVELS[effort],
  };
}

export function resolveMoveGeminiRoute(req: AnalysisRequestExtended): {
  model: GeminiCoachModel;
  modelId: string;
  thinkingLevel: GeminiThinkingLevel;
  maxOutputTokens: number;
  promptMode: 'fast' | 'deep';
  responseJsonSchema: Record<string, unknown>;
  routedTier: MoveRoutedTier;
} {
  const requestedModel = asGeminiModel(req.coachModel);
  const effort = req.coachEffort ?? 'medium';

  if (req.analysisMode === 'fast') {
    if (!isCriticalMoveForRouting(req)) {
      return {
        model: 'gemini-flash-lite',
        modelId: GEMINI_MODEL_IDS['gemini-flash-lite'],
        thinkingLevel: 'MINIMAL',
        maxOutputTokens: 1024,
        promptMode: 'fast',
        responseJsonSchema: FAST_MOVE_ANALYSIS_JSON_SCHEMA,
        routedTier: 'fast',
      };
    }

    return {
      model: requestedModel,
      modelId: GEMINI_MODEL_IDS[requestedModel],
      thinkingLevel: GEMINI_THINKING_LEVELS[effort],
      maxOutputTokens: Math.min(MOVE_MAX_OUTPUT_TOKENS[effort], 4096),
      promptMode: 'fast',
      responseJsonSchema: FAST_MOVE_ANALYSIS_JSON_SCHEMA,
      routedTier: 'critical',
    };
  }

  return {
    model: requestedModel,
    modelId: GEMINI_MODEL_IDS[requestedModel],
    thinkingLevel: GEMINI_THINKING_LEVELS[effort],
    maxOutputTokens: MOVE_MAX_OUTPUT_TOKENS[effort],
    promptMode: 'deep',
    responseJsonSchema: MOVE_ANALYSIS_JSON_SCHEMA,
    routedTier: 'deep',
  };
}

export async function analyzeMoveWithGemini(
  req: AnalysisRequestExtended,
  apiKey: string | null,
): Promise<AIAnalysisResponse> {
  const language = req.coachLanguage ?? 'en';
  const route = resolveMoveGeminiRoute(req);
  const text = await createGeminiText({
    apiKey,
    model: route.model,
    thinkingLevel: route.thinkingLevel,
    system: getSystemPrompt(req.coachLevel, language, route.promptMode),
    prompt: buildMoveAnalysisPrompt(req),
    maxOutputTokens: route.maxOutputTokens,
    timeoutMs: MOVE_TIMEOUT_MS,
    responseJsonSchema: route.responseJsonSchema,
  });

  return parseAIResponse(text, language);
}

export async function* streamMoveAnalysisWithGemini(
  req: AnalysisRequestExtended,
  apiKey: string | null,
): AsyncGenerator<MoveStreamEvent> {
  if (!apiKey) {
    throw new CoachProviderError('missing_config', 'Gemini API key is not configured');
  }

  const language = req.coachLanguage ?? 'en';
  const route = resolveMoveGeminiRoute(req);
  const response = await fetchGemini(
    apiKey,
    {
      model: route.model,
      thinkingLevel: route.thinkingLevel,
      system: getSystemPrompt(req.coachLevel, language, route.promptMode),
      prompt: buildMoveAnalysisPrompt(req),
      maxOutputTokens: route.maxOutputTokens,
      timeoutMs: MOVE_TIMEOUT_MS,
      responseJsonSchema: route.responseJsonSchema,
    },
    true,
  );

  if (!response.ok) {
    throw providerFailure(response.status);
  }

  let accumulated = '';
  let lastSerializedPartial = '';

  for await (const chunk of readGeminiSseChunks(response)) {
    accumulated += chunk;
    const partial = extractPartialAnalysis(accumulated, language);
    if (!partial) {
      continue;
    }

    const serialized = JSON.stringify(partial);
    if (serialized !== lastSerializedPartial) {
      lastSerializedPartial = serialized;
      yield {
        type: 'delta',
        partial,
        routedTier: route.routedTier,
        routedModel: route.model,
      };
    }
  }

  if (!accumulated.trim()) {
    throw new CoachProviderError('upstream', 'Gemini response did not include text output');
  }

  yield {
    type: 'done',
    result: parseAIResponse(accumulated, language),
    routedTier: route.routedTier,
    routedModel: route.model,
  };
}

export async function analyzeGameWithGemini(
  moveHistory: MoveNode[],
  options: {
    apiKey: string | null;
    botStrength?: number;
    coachMemoryNotes?: string[];
    model: GeminiCoachModel;
    effort: CoachEffort;
    language: 'en' | 'th';
    playerColor?: 'w' | 'b';
    result?: 'win' | 'loss' | 'draw';
  },
): Promise<GameStoryResponse> {
  const text = await createGeminiText({
    apiKey: options.apiKey,
    model: options.model,
    thinkingLevel: GEMINI_THINKING_LEVELS[options.effort],
    system: 'You are an expert chess coach. Return only valid JSON matching the requested schema.',
    prompt: buildGameStoryPrompt(moveHistory, {
      botStrength: options.botStrength,
      coachMemoryNotes: options.coachMemoryNotes,
      language: options.language,
      playerColor: options.playerColor,
      result: options.result,
    }),
    maxOutputTokens: GAME_MAX_OUTPUT_TOKENS[options.effort],
    timeoutMs: GAME_TIMEOUT_MS,
    responseJsonSchema: GAME_STORY_JSON_SCHEMA,
  });

  try {
    return parseGameStoryResponse(text, options.language);
  } catch {
    throw new CoachProviderError('upstream', 'Gemini returned an incomplete game review');
  }
}

export async function askFollowUpWithGemini(options: {
  apiKey: string | null;
  question: string;
  context: { fen: string; moveHistory: string[]; language?: 'en' | 'th' };
  model: GeminiCoachModel;
  effort: CoachEffort;
}): Promise<string> {
  const language = options.context.language ?? 'en';
  const route = resolveFollowUpGeminiRoute(options.model, options.effort);
  const text = await createGeminiText({
    apiKey: options.apiKey,
    model: route.model,
    thinkingLevel: route.thinkingLevel,
    system: 'You are an expert chess coach. Answer concisely in plain text.',
    prompt: buildFollowUpPrompt(options.question, options.context),
    maxOutputTokens: FOLLOWUP_MAX_OUTPUT_TOKENS[options.effort],
    timeoutMs: MOVE_TIMEOUT_MS,
  });

  return annotatePieceGlyphs(text, language);
}

export async function* streamFollowUpWithGemini(options: {
  apiKey: string | null;
  question: string;
  context: { fen: string; moveHistory: string[]; language?: 'en' | 'th' };
  model: GeminiCoachModel;
  effort: CoachEffort;
}): AsyncGenerator<FollowUpStreamEvent> {
  if (!options.apiKey) {
    throw new CoachProviderError('missing_config', 'Gemini API key is not configured');
  }

  const language = options.context.language ?? 'en';
  const route = resolveFollowUpGeminiRoute(options.model, options.effort);
  const response = await fetchGemini(
    options.apiKey,
    {
      model: route.model,
      thinkingLevel: route.thinkingLevel,
      system: 'You are an expert chess coach. Answer concisely in plain text.',
      prompt: buildFollowUpPrompt(options.question, options.context),
      maxOutputTokens: FOLLOWUP_MAX_OUTPUT_TOKENS[options.effort],
      timeoutMs: MOVE_TIMEOUT_MS,
    },
    true,
  );

  if (!response.ok) {
    throw providerFailure(response.status);
  }

  let accumulated = '';
  for await (const chunk of readGeminiSseChunks(response)) {
    accumulated += chunk;
    const formatted = annotatePieceGlyphs(accumulated.trim(), language);
    if (formatted) {
      yield { type: 'delta', text: formatted };
    }
  }

  const finalText = annotatePieceGlyphs(accumulated.trim(), language);
  if (!finalText) {
    throw new CoachProviderError('upstream', 'Gemini response did not include text output');
  }

  yield { type: 'done', result: finalText };
}

async function createGeminiText(options: {
  apiKey: string | null;
  model: GeminiCoachModel;
  thinkingLevel: GeminiThinkingLevel;
  system: string;
  prompt: string;
  maxOutputTokens: number;
  timeoutMs: number;
  responseJsonSchema?: Record<string, unknown>;
}): Promise<string> {
  if (!options.apiKey) {
    throw new CoachProviderError('missing_config', 'Gemini API key is not configured');
  }

  const response = await fetchGemini(options.apiKey, options, false);
  const payload = (await response.json().catch(() => ({}))) as GeminiResponse;

  if (!response.ok) {
    throw providerFailure(response.status);
  }

  return extractGeminiText(payload);
}

async function fetchGemini(
  apiKey: string,
  options: {
    model: GeminiCoachModel;
    thinkingLevel: GeminiThinkingLevel;
    system: string;
    prompt: string;
    maxOutputTokens: number;
    timeoutMs: number;
    responseJsonSchema?: Record<string, unknown>;
  },
  stream: boolean,
) {
  const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
  const url = `${GEMINI_API_BASE_URL}/${GEMINI_MODEL_IDS[options.model]}:${action}`;
  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: options.maxOutputTokens,
    thinkingConfig: {
      thinkingLevel: options.thinkingLevel,
      includeThoughts: false,
    },
  };

  if (options.responseJsonSchema) {
    generationConfig.responseMimeType = 'application/json';
    generationConfig.responseJsonSchema = options.responseJsonSchema;
  }

  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(options.timeoutMs)
      : undefined;

  try {
    return await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      ...(signal ? { signal } : {}),
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: options.system }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: options.prompt }],
          },
        ],
        generationConfig,
      }),
    });
  } catch {
    throw new CoachProviderError('upstream', 'Gemini request failed');
  }
}

async function* readGeminiSseChunks(response: Response): AsyncGenerator<string> {
  if (!response.body) {
    throw new CoachProviderError('upstream', 'Gemini stream did not include a response body');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let dataLines: string[] = [];

  const flushEvent = () => {
    if (dataLines.length === 0) {
      return '';
    }
    const rawData = dataLines.join('\n').trim();
    dataLines = [];
    if (!rawData || rawData === '[DONE]') {
      return '';
    }
    try {
      const payload = JSON.parse(rawData) as GeminiResponse;
      return extractGeminiChunkText(payload);
    } catch {
      return '';
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);

        if (line === '') {
          const text = flushEvent();
          if (text) {
            yield text;
          }
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }

        newlineIndex = buffer.indexOf('\n');
      }
    }

    buffer += decoder.decode().replace(/\r\n/g, '\n');
    if (buffer.startsWith('data:')) {
      dataLines.push(buffer.slice(5).trimStart());
    }

    const trailingText = flushEvent();
    if (trailingText) {
      yield trailingText;
    }
  } finally {
    reader.releaseLock();
  }
}

function asGeminiModel(model: AnalysisRequestExtended['coachModel']): GeminiCoachModel {
  if (isGeminiCoachModel(model)) {
    return model;
  }
  throw new Error('Gemini provider requires a Gemini coach model');
}

function providerFailure(status: number): CoachProviderError {
  if (status === 401 || status === 403) {
    return new CoachProviderError('auth_failed', 'Gemini API key was rejected');
  }
  if (status === 429) {
    return new CoachProviderError('rate_limited', 'Gemini API rate limit exceeded');
  }
  return new CoachProviderError('upstream', 'Gemini request failed');
}

export function extractGeminiChunkText(payload: GeminiResponse): string {
  const candidate = Array.isArray(payload.candidates) ? payload.candidates[0] : undefined;
  const parts = candidate?.content?.parts;
  if (!Array.isArray(parts)) {
    return '';
  }

  return parts
    .filter((part) => Boolean(part) && typeof part === 'object' && part.thought !== true)
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('');
}

function extractGeminiText(payload: GeminiResponse): string {
  const candidate = Array.isArray(payload.candidates) ? payload.candidates[0] : undefined;
  const parts = candidate?.content?.parts;

  if (!Array.isArray(parts)) {
    throw new CoachProviderError('upstream', 'Gemini response did not include content parts');
  }

  const text = parts
    .filter((part) => Boolean(part) && typeof part === 'object' && part.thought !== true)
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();

  if (!text) {
    throw new CoachProviderError('upstream', 'Gemini response did not include text output');
  }

  return text;
}
