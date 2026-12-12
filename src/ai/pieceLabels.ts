import type { AIAnalysisResponse, GameStoryResponse } from '@/types/chess';

const THAI_PIECE_LABELS: Record<string, string> = {
  '♔': 'คิง',
  '♕': 'ควีน',
  '♖': 'เรือ',
  '♗': 'บิชอป',
  '♘': 'ม้า',
  '♙': 'เบี้ย',
  '♚': 'คิง',
  '♛': 'ควีน',
  '♜': 'เรือ',
  '♝': 'บิชอป',
  '♞': 'ม้า',
  '♟': 'เบี้ย',
};

const ENGLISH_PIECE_LABELS: Record<string, string> = {
  '♔': 'King',
  '♕': 'Queen',
  '♖': 'Rook',
  '♗': 'Bishop',
  '♘': 'Knight',
  '♙': 'Pawn',
  '♚': 'King',
  '♛': 'Queen',
  '♜': 'Rook',
  '♝': 'Bishop',
  '♞': 'Knight',
  '♟': 'Pawn',
};

const GLYPH_DETECT_REGEX = /[♔♕♖♗♘♙♚♛♜♝♞♟]/;
const UNWRAPPED_GLYPH_REGEX = /([♔♕♖♗♘♙♚♛♜♝♞♟])(?!\s*\()/g;

export function annotatePieceGlyphs(text: string, language: 'en' | 'th' = 'en'): string {
  if (!text || !GLYPH_DETECT_REGEX.test(text)) {
    return text;
  }

  const labels = language === 'th' ? THAI_PIECE_LABELS : ENGLISH_PIECE_LABELS;
  return text.replace(UNWRAPPED_GLYPH_REGEX, (glyph) => {
    const label = labels[glyph];
    return label ? `${glyph} (${label})` : glyph;
  });
}

function annotateNullable(value: string | null | undefined, language: 'en' | 'th'): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return annotatePieceGlyphs(value, language);
}

export function annotateAnalysisResponse(
  response: AIAnalysisResponse,
  language: 'en' | 'th' = 'en',
): AIAnalysisResponse {
  return {
    ...response,
    shortSummary: annotatePieceGlyphs(response.shortSummary, language),
    fullExplanation: annotatePieceGlyphs(response.fullExplanation, language),
    warning: annotateNullable(response.warning, language),
    betterMoveExplanation: annotateNullable(response.betterMoveExplanation, language),
    strategicConcepts: response.strategicConcepts.map((item) => annotatePieceGlyphs(item, language)),
    coachAdvice: annotatePieceGlyphs(response.coachAdvice, language),
    botReplyExplanation: annotateNullable(response.botReplyExplanation, language),
  };
}

export function annotateGameStoryResponse(
  response: GameStoryResponse,
  language: 'en' | 'th' = 'en',
): GameStoryResponse {
  return {
    ...response,
    title: annotatePieceGlyphs(response.title, language),
    phases: response.phases.map((phase) => ({
      ...phase,
      summary: annotatePieceGlyphs(phase.summary, language),
      keyMoves: phase.keyMoves.map((move) => ({
        ...move,
        explanation: annotatePieceGlyphs(move.explanation, language),
      })),
    })),
    overallAdvice: annotatePieceGlyphs(response.overallAdvice, language),
    playerStrengths: response.playerStrengths.map((item) => annotatePieceGlyphs(item, language)),
    playerWeaknesses: response.playerWeaknesses.map((item) => annotatePieceGlyphs(item, language)),
  };
}
