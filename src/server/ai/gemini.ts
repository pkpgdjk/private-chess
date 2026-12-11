import 'server-only';

import {
  buildFollowUpPrompt,
  buildGameStoryPrompt,
  buildMoveAnalysisPrompt,
  getSystemPrompt,
} from '@/ai/prompts';
import { parseAIResponse, parseGameStoryResponse } from '@/ai/parser';
import { CoachProviderError } from '@/server/ai/errors';
import type {
  AIAnalysisResponse,
  AnalysisRequestExtended,
  CoachEffort,
  GameStoryResponse,
  GeminiCoachModel,
  MoveNode,
} from '@/types/chess';

const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const MOVE_TIMEOUT_MS = 45_000;
const GAME_TIMEOUT_MS = 60_000;

export const GEMINI_MODEL_IDS: Record<GeminiCoachModel, string> = {
  'gemini-hydrogen': 'gemini-4-hydrogen',
  'gemini-neon': 'gemini-4-neon',
  'gemini-flash': 'gemini-3.8-flash',
};

const GEMINI_THINKING_LEVELS: Record<CoachEffort, 'LOW' | 'MEDIUM' | 'HIGH'> = {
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

const MOVE_ANALYSIS_JSON_SCHEMA = {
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

export async function analyzeMoveWithGemini(
  req: AnalysisRequestExtended,
  apiKey: string | null,
): Promise<AIAnalysisResponse> {
  const effort = req.coachEffort ?? 'medium';
  const text = await createGeminiText({
    apiKey,
    model: asGeminiModel(req.coachModel),
    effort,
    system: getSystemPrompt(req.coachLevel, req.coachLanguage ?? 'en'),
    prompt: buildMoveAnalysisPrompt(req),
    maxOutputTokens: MOVE_MAX_OUTPUT_TOKENS[effort],
    timeoutMs: MOVE_TIMEOUT_MS,
    responseJsonSchema: MOVE_ANALYSIS_JSON_SCHEMA,
  });

  return parseAIResponse(text);
}

export async function analyzeGameWithGemini(
  moveHistory: MoveNode[],
  options: {
    apiKey: string | null;
    botStrength?: number;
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
    effort: options.effort,
    system: 'You are an expert chess coach. Return only valid JSON matching the requested schema.',
    prompt: buildGameStoryPrompt(moveHistory, {
      botStrength: options.botStrength,
      language: options.language,
      playerColor: options.playerColor,
      result: options.result,
    }),
    maxOutputTokens: GAME_MAX_OUTPUT_TOKENS[options.effort],
    timeoutMs: GAME_TIMEOUT_MS,
    responseJsonSchema: GAME_STORY_JSON_SCHEMA,
  });

  try {
    return parseGameStoryResponse(text);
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
  return createGeminiText({
    apiKey: options.apiKey,
    model: options.model,
    effort: options.effort,
    system: 'You are an expert chess coach. Answer concisely in plain text.',
    prompt: buildFollowUpPrompt(options.question, options.context),
    maxOutputTokens: FOLLOWUP_MAX_OUTPUT_TOKENS[options.effort],
    timeoutMs: MOVE_TIMEOUT_MS,
  });
}

async function createGeminiText(options: {
  apiKey: string | null;
  model: GeminiCoachModel;
  effort: CoachEffort;
  system: string;
  prompt: string;
  maxOutputTokens: number;
  timeoutMs: number;
  responseJsonSchema?: Record<string, unknown>;
}): Promise<string> {
  if (!options.apiKey) {
    throw new CoachProviderError('missing_config', 'Gemini API key is not configured');
  }

  const response = await fetchGemini(options.apiKey, options);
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
    effort: CoachEffort;
    system: string;
    prompt: string;
    maxOutputTokens: number;
    timeoutMs: number;
    responseJsonSchema?: Record<string, unknown>;
  },
) {
  const url = `${GEMINI_API_BASE_URL}/${GEMINI_MODEL_IDS[options.model]}:generateContent`;
  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: options.maxOutputTokens,
    thinkingConfig: {
      thinkingLevel: GEMINI_THINKING_LEVELS[options.effort],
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

function asGeminiModel(model: AnalysisRequestExtended['coachModel']): GeminiCoachModel {
  if (model === 'gemini-hydrogen' || model === 'gemini-neon' || model === 'gemini-flash') {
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
