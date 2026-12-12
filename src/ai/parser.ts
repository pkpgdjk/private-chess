import type { AIAnalysisResponse, GameStoryResponse, MoveQuality } from '@/types/chess';

import {
  annotateAnalysisResponse,
  annotateGameStoryResponse,
  annotatePieceGlyphs,
} from './pieceLabels';

const VALID_QUALITIES: MoveQuality[] = ['brilliant', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'];

export function parseAIResponse(
  text: string,
  language: 'en' | 'th' = 'en',
): AIAnalysisResponse {
  try {
    const cleaned = extractJson(text);
    const parsed = JSON.parse(cleaned);
    return annotateAnalysisResponse(validateAnalysisResponse(parsed), language);
  } catch {
    const partial = createPartialAnalysisResponse(text);
    if (partial) return annotateAnalysisResponse(partial, language);
    return createFallbackResponse();
  }
}

export function extractPartialAnalysis(
  text: string,
  language: 'en' | 'th' = 'en',
): Partial<AIAnalysisResponse> | null {
  const partial: Partial<AIAnalysisResponse> = {};
  const qualityRaw = extractPartialStringField(text, 'quality');
  const shortSummary = extractPartialStringField(text, 'shortSummary');
  const fullExplanation = extractPartialStringField(text, 'fullExplanation');
  const warning = extractPartialStringField(text, 'warning');
  const betterMoveExplanation = extractPartialStringField(text, 'betterMoveExplanation');
  const coachAdvice = extractPartialStringField(text, 'coachAdvice');
  const botReplySan = extractPartialStringField(text, 'botReplySan');
  const botReplyExplanation = extractPartialStringField(text, 'botReplyExplanation');
  const focusSquares = normalizeFocusSquares(extractPartialStringArray(text, 'focusSquares'));
  const tags = normalizeUniqueStrings(extractPartialStringArray(text, 'tags'), 4);

  if (qualityRaw && VALID_QUALITIES.includes(qualityRaw as MoveQuality)) {
    partial.quality = qualityRaw as MoveQuality;
  }
  if (shortSummary) {
    partial.shortSummary = annotatePieceGlyphs(shortSummary, language);
  }
  if (fullExplanation) {
    partial.fullExplanation = annotatePieceGlyphs(fullExplanation, language);
  }
  if (warning) {
    partial.warning = annotatePieceGlyphs(warning, language);
  }
  if (betterMoveExplanation) {
    partial.betterMoveExplanation = annotatePieceGlyphs(betterMoveExplanation, language);
  }
  if (coachAdvice) {
    partial.coachAdvice = annotatePieceGlyphs(coachAdvice, language);
  }
  if (botReplySan) {
    partial.botReplySan = botReplySan;
  }
  if (botReplyExplanation) {
    partial.botReplyExplanation = annotatePieceGlyphs(botReplyExplanation, language);
  }
  if (focusSquares.length > 0) {
    partial.focusSquares = focusSquares;
  }
  if (tags.length > 0) {
    partial.tags = tags;
  }

  return Object.keys(partial).length > 0 ? partial : null;
}

export function parseGameStoryResponse(
  text: string,
  language: 'en' | 'th' = 'en',
): GameStoryResponse {
  const cleaned = extractJson(text);
  const parsed = JSON.parse(cleaned);
  return annotateGameStoryResponse(validateGameStoryResponse(parsed), language);
}

function extractJson(text: string): string {
  // Strip markdown fences
  let cleaned = text.trim();

  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.slice(7);
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.slice(3);
  }

  if (cleaned.endsWith('```')) {
    cleaned = cleaned.slice(0, -3);
  }

  cleaned = cleaned.trim();

  // Find the first '{' and last '}'
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');

  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  return cleaned;
}

function validateAnalysisResponse(parsed: unknown): AIAnalysisResponse {
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Parsed value is not an object');
  }

  const obj = parsed as Record<string, unknown>;

  const quality = parseQuality(obj.quality);
  const shortSummary = parseString(obj.shortSummary, 'No summary available').trim() || 'No summary available';
  const rawFullExplanation = parseNullableString(obj.fullExplanation);
  const fullExplanation = rawFullExplanation ?? shortSummary;
  const warning = parseNullableString(obj.warning);
  const betterMove = parseNullableString(obj.betterMove);
  const betterMoveExplanation = parseNullableString(obj.betterMoveExplanation);
  const strategicConcepts = normalizeUniqueStrings(parseStringArray(obj.strategicConcepts));
  const coachAdvice =
    parseString(obj.coachAdvice, 'Keep practicing and focus on fundamentals.').trim() ||
    'Keep practicing and focus on fundamentals.';
  const focusSquares = normalizeFocusSquares(parseStringArray(obj.focusSquares));
  const tags = normalizeUniqueStrings(parseStringArray(obj.tags), 4);
  const botReplySan = parseNullableString(obj.botReplySan);
  const botReplyExplanation = parseNullableString(obj.botReplyExplanation);

  return {
    quality,
    shortSummary,
    fullExplanation,
    warning,
    betterMove,
    betterMoveExplanation,
    strategicConcepts,
    coachAdvice,
    focusSquares,
    tags,
    botReplySan,
    botReplyExplanation,
  };
}

function isAlgebraicSquare(s: string): boolean {
  return /^[a-h][1-8]$/.test(s);
}

function validateGameStoryResponse(parsed: unknown): GameStoryResponse {
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Parsed value is not an object');
  }

  const obj = parsed as Record<string, unknown>;

  const title = parseRequiredString(obj.title, 'title');
  const phases = parsePhases(obj.phases);
  const overallAdvice = parseRequiredString(obj.overallAdvice, 'overallAdvice');
  const playerStrengths = normalizeUniqueStrings(parseStringArray(obj.playerStrengths));
  const playerWeaknesses = normalizeUniqueStrings(parseStringArray(obj.playerWeaknesses));

  const response = {
    title,
    phases,
    overallAdvice,
    playerStrengths,
    playerWeaknesses,
  };

  assertUsableGameStory(response);

  return response;
}

function parseQuality(value: unknown): MoveQuality {
  if (typeof value === 'string' && VALID_QUALITIES.includes(value as MoveQuality)) {
    return value as MoveQuality;
  }
  return 'good';
}

function parseString(value: unknown, defaultValue: string): string {
  if (typeof value === 'string') {
    return value;
  }
  return defaultValue;
}

function parseRequiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Missing required game-review field: ${field}`);
  }
  return value.trim();
}

function parseNullableString(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  return null;
}

function normalizeFocusSquares(squares: string[]): string[] {
  return Array.from(
    new Set(
      squares
        .map((square) => square.trim().toLowerCase())
        .filter(isAlgebraicSquare),
    ),
  ).slice(0, 4);
}

function normalizeUniqueStrings(values: string[], limit?: number): string[] {
  const unique = Array.from(
    new Set(values.map((value) => value.trim()).filter(Boolean)),
  );
  return typeof limit === 'number' ? unique.slice(0, limit) : unique;
}

function parseStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string');
  }
  return [];
}

function createPartialAnalysisResponse(text: string): AIAnalysisResponse | null {
  const shortSummary = extractPartialStringField(text, 'shortSummary');
  const fullExplanation = extractPartialStringField(text, 'fullExplanation');
  const coachAdvice = extractPartialStringField(text, 'coachAdvice');
  const warning = extractPartialStringField(text, 'warning');
  const betterMove = extractPartialStringField(text, 'betterMove');
  const betterMoveExplanation = extractPartialStringField(text, 'betterMoveExplanation');
  const botReplySan = extractPartialStringField(text, 'botReplySan');
  const botReplyExplanation = extractPartialStringField(text, 'botReplyExplanation');
  const quality = parseQuality(extractPartialStringField(text, 'quality'));
  const focusSquares = normalizeFocusSquares(extractPartialStringArray(text, 'focusSquares'));
  const tags = normalizeUniqueStrings(extractPartialStringArray(text, 'tags'), 4);
  const strategicConcepts = normalizeUniqueStrings(extractPartialStringArray(text, 'strategicConcepts'));

  if (!shortSummary && !fullExplanation && !coachAdvice) {
    return null;
  }

  const summary = shortSummary || coachAdvice || 'Analysis received';
  const explanation = fullExplanation || shortSummary || coachAdvice || 'The coach reply was shorter than expected.';

  return {
    quality,
    shortSummary: summary,
    fullExplanation: explanation,
    warning,
    betterMove,
    betterMoveExplanation,
    strategicConcepts,
    coachAdvice: coachAdvice || summary,
    focusSquares,
    tags,
    botReplySan,
    botReplyExplanation,
  };
}

function extractPartialStringField(text: string, key: string): string | null {
  const marker = `"${key}"`;
  const markerIndex = text.indexOf(marker);
  if (markerIndex === -1) return null;
  const colonIndex = text.indexOf(':', markerIndex + marker.length);
  if (colonIndex === -1) return null;
  const afterColon = text.slice(colonIndex + 1).trimStart();
  if (afterColon.startsWith('null')) return null;
  if (!afterColon.startsWith('"')) return null;

  let value = '';
  let escaped = false;
  for (let i = 1; i < afterColon.length; i++) {
    const char = afterColon[i];
    if (escaped) {
      value += decodeEscapedChar(char);
      escaped = false;
      continue;
    }
    if (char === '\\') {
      escaped = true;
      continue;
    }
    if (char === '"') {
      break;
    }
    value += char;
  }

  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function decodeEscapedChar(char: string): string {
  if (char === 'n') return ' ';
  if (char === 'r') return ' ';
  if (char === 't') return ' ';
  return char;
}

function extractPartialStringArray(text: string, key: string): string[] {
  const marker = `"${key}"`;
  const markerIndex = text.indexOf(marker);
  if (markerIndex === -1) return [];
  const arrayStart = text.indexOf('[', markerIndex + marker.length);
  if (arrayStart === -1) return [];
  const nextField = text.indexOf('\n  "', arrayStart + 1);
  const arrayEnd = text.indexOf(']', arrayStart + 1);
  const end = arrayEnd !== -1 ? arrayEnd : nextField !== -1 ? nextField : text.length;
  const slice = text.slice(arrayStart, end);
  const values: string[] = [];
  const regex = /"((?:[^"\\]|\\.)*)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(slice)) !== null) {
    values.push(match[1].replace(/\\n/g, ' ').replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
  }
  return values;
}

function parsePhases(value: unknown): GameStoryResponse['phases'] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((phase): GameStoryResponse['phases'][number] | null => {
      if (!phase || typeof phase !== 'object') return null;

      const phaseName = (phase as Record<string, unknown>).phase;
      const summary = parseString((phase as Record<string, unknown>).summary, '').trim();
      const keyMovesRaw = (phase as Record<string, unknown>).keyMoves;

      const phaseValue =
        phaseName === 'opening' || phaseName === 'middlegame' || phaseName === 'endgame'
          ? phaseName
          : 'opening';

      const keyMoves: { moveNumber: number; san: string; explanation: string }[] = [];

      if (Array.isArray(keyMovesRaw)) {
        keyMovesRaw.forEach((km) => {
          if (km && typeof km === 'object') {
            const moveNumber = Number((km as Record<string, unknown>).moveNumber);
            const san = parseString((km as Record<string, unknown>).san, '').trim();
            const explanation = parseString((km as Record<string, unknown>).explanation, '').trim();
            if (!Number.isNaN(moveNumber) && san && explanation) {
              keyMoves.push({ moveNumber, san, explanation });
            }
          }
        });
      }

      return { phase: phaseValue, summary, keyMoves };
    })
    .filter((p): p is GameStoryResponse['phases'][number] => p !== null);
}

function assertUsableGameStory(response: GameStoryResponse) {
  const keyMoveCount = response.phases.reduce((count, phase) => count + phase.keyMoves.length, 0);

  if (response.phases.length === 0) {
    throw new Error('Game review has no phases');
  }

  if (response.phases.some((phase) => phase.summary.trim().length < 40)) {
    throw new Error('Game review phase summary is too shallow');
  }

  if (keyMoveCount < 2) {
    throw new Error('Game review must include at least two concrete key moves');
  }

  if (response.overallAdvice.trim().length < 50) {
    throw new Error('Game review overall advice is too shallow');
  }

  if (response.playerStrengths.length < 2 || response.playerWeaknesses.length < 2) {
    throw new Error('Game review must include multiple strengths and weaknesses');
  }
}

function createFallbackResponse(): AIAnalysisResponse {
  return {
    quality: 'good',
    shortSummary: 'Analysis unavailable',
    fullExplanation: 'The coach reply was incomplete. Please try again after the next move.',
    warning: null,
    betterMove: null,
    betterMoveExplanation: null,
    strategicConcepts: [],
    coachAdvice: 'Focus on developing pieces and controlling the center.',
    focusSquares: [],
    tags: [],
    botReplySan: null,
    botReplyExplanation: null,
  };
}
