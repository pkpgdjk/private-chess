import 'server-only';

import { analyzeGameWithAnthropic, analyzeMoveWithAnthropic, askFollowUpWithAnthropic } from './anthropic';
import {
  analyzeGameWithGemini,
  analyzeMoveWithGemini,
  askFollowUpWithGemini,
  isGeminiCoachModel,
  streamFollowUpWithGemini,
  streamMoveAnalysisWithGemini,
  type FollowUpStreamEvent,
  type MoveStreamEvent,
} from './gemini';
import { analyzeGameWithOpenAI, analyzeMoveWithOpenAI, askFollowUpWithOpenAI } from './openai';

import type {
  AIAnalysisResponse,
  AnalysisRequestExtended,
  CoachEffort,
  CoachModel,
  CoachProvider,
  GameStoryResponse,
  MoveNode,
} from '@/types/chess';

export async function analyzeMoveServer(
  req: AnalysisRequestExtended,
  apiKey: string | null,
): Promise<AIAnalysisResponse> {
  switch (req.coachProvider) {
    case 'gemini':
      return analyzeMoveWithGemini(req, apiKey);
    case 'openai':
      return analyzeMoveWithOpenAI(req, apiKey);
    case 'anthropic':
      return analyzeMoveWithAnthropic(req, apiKey);
    default:
      throw new Error(`Unsupported coach provider: ${String(req.coachProvider)}`);
  }
}

export async function* streamMoveServer(
  req: AnalysisRequestExtended,
  apiKey: string | null,
): AsyncGenerator<MoveStreamEvent> {
  if (req.coachProvider === 'gemini') {
    yield* streamMoveAnalysisWithGemini(req, apiKey);
    return;
  }

  const result = await analyzeMoveServer(req, apiKey);
  yield {
    type: 'done',
    result,
    routedTier: req.analysisMode === 'fast' ? 'fast' : 'deep',
    routedModel: req.coachModel ?? 'gpt-mini',
  };
}

export async function analyzeGameServer(options: {
  apiKey: string | null;
  provider: CoachProvider;
  model: CoachModel;
  effort: CoachEffort;
  language: 'en' | 'th';
  moveHistory: MoveNode[];
  playerColor?: 'w' | 'b';
  result?: 'win' | 'loss' | 'draw';
  botStrength?: number;
  coachMemoryNotes?: string[];
}): Promise<GameStoryResponse> {
  if (options.provider === 'gemini') {
    if (!isGeminiCoachModel(options.model)) {
      throw new Error('Gemini provider requires a Gemini coach model');
    }
    return analyzeGameWithGemini(options.moveHistory, {
      apiKey: options.apiKey,
      botStrength: options.botStrength,
      coachMemoryNotes: options.coachMemoryNotes,
      model: options.model,
      effort: options.effort,
      language: options.language,
      playerColor: options.playerColor,
      result: options.result,
    });
  }

  if (options.provider === 'openai') {
    if (options.model !== 'gpt-mini' && options.model !== 'gpt') {
      throw new Error('OpenAI provider requires an OpenAI coach model');
    }
    return analyzeGameWithOpenAI(options.moveHistory, {
      apiKey: options.apiKey,
      botStrength: options.botStrength,
      coachMemoryNotes: options.coachMemoryNotes,
      model: options.model,
      effort: options.effort,
      language: options.language,
      playerColor: options.playerColor,
      result: options.result,
    });
  }

  if (options.model !== 'haiku' && options.model !== 'sonnet') {
    throw new Error('Anthropic provider requires an Anthropic coach model');
  }

  return analyzeGameWithAnthropic(options.moveHistory, {
    apiKey: options.apiKey,
    botStrength: options.botStrength,
    coachMemoryNotes: options.coachMemoryNotes,
    model: options.model,
    effort: options.effort,
    language: options.language,
    playerColor: options.playerColor,
    result: options.result,
  });
}

export async function askFollowUpServer(options: {
  apiKey: string | null;
  provider: CoachProvider;
  model: CoachModel;
  effort: CoachEffort;
  question: string;
  context: { fen: string; moveHistory: string[]; language?: 'en' | 'th' };
}): Promise<string> {
  if (options.provider === 'gemini') {
    if (!isGeminiCoachModel(options.model)) {
      throw new Error('Gemini provider requires a Gemini coach model');
    }
    return askFollowUpWithGemini({
      apiKey: options.apiKey,
      question: options.question,
      context: options.context,
      model: options.model,
      effort: options.effort,
    });
  }

  if (options.provider === 'openai') {
    if (options.model !== 'gpt-mini' && options.model !== 'gpt') {
      throw new Error('OpenAI provider requires an OpenAI coach model');
    }
    return askFollowUpWithOpenAI({
      apiKey: options.apiKey,
      question: options.question,
      context: options.context,
      model: options.model,
      effort: options.effort,
    });
  }

  if (options.model !== 'haiku' && options.model !== 'sonnet') {
    throw new Error('Anthropic provider requires an Anthropic coach model');
  }

  return askFollowUpWithAnthropic({
    apiKey: options.apiKey,
    question: options.question,
    context: options.context,
    model: options.model,
    effort: options.effort,
  });
}

export async function* streamFollowUpServer(options: {
  apiKey: string | null;
  provider: CoachProvider;
  model: CoachModel;
  effort: CoachEffort;
  question: string;
  context: { fen: string; moveHistory: string[]; language?: 'en' | 'th' };
}): AsyncGenerator<FollowUpStreamEvent> {
  if (options.provider === 'gemini') {
    if (!isGeminiCoachModel(options.model)) {
      throw new Error('Gemini provider requires a Gemini coach model');
    }
    yield* streamFollowUpWithGemini({
      apiKey: options.apiKey,
      question: options.question,
      context: options.context,
      model: options.model,
      effort: options.effort,
    });
    return;
  }

  const result = await askFollowUpServer(options);
  yield { type: 'done', result };
}
