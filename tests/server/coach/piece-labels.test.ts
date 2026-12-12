import { describe, expect, it } from 'vitest';

import { extractPartialAnalysis, parseAIResponse } from '@/ai/parser';
import { annotatePieceGlyphs } from '@/ai/pieceLabels';

describe('piece glyph annotations', () => {
  it('annotates all 12 chess glyphs with Thai or English names in parentheses', () => {
    const thai = annotatePieceGlyphs('♔ ♕ ♖ ♗ ♘ ♙ ♚ ♛ ♜ ♝ ♞ ♟', 'th');
    expect(thai).toBe(
      '♔ (คิง) ♕ (ควีน) ♖ (เรือ) ♗ (บิชอป) ♘ (ม้า) ♙ (เบี้ย) ' +
      '♚ (คิง) ♛ (ควีน) ♜ (เรือ) ♝ (บิชอป) ♞ (ม้า) ♟ (เบี้ย)',
    );

    const english = annotatePieceGlyphs('♔ ♕ ♖ ♗ ♘ ♙ ♚ ♛ ♜ ♝ ♞ ♟', 'en');
    expect(english).toBe(
      '♔ (King) ♕ (Queen) ♖ (Rook) ♗ (Bishop) ♘ (Knight) ♙ (Pawn) ' +
      '♚ (King) ♛ (Queen) ♜ (Rook) ♝ (Bishop) ♞ (Knight) ♟ (Pawn)',
    );
  });

  it('does not double-wrap already annotated glyphs and leaves SAN notation untouched', () => {
    const input = 'เล่น Nf3 เอา ♘ (ม้า) คุมกลางและขู่ ♟ ตรง e5 และป้อม O-O';
    expect(annotatePieceGlyphs(input, 'th')).toBe(
      'เล่น Nf3 เอา ♘ (ม้า) คุมกลางและขู่ ♟ (เบี้ย) ตรง e5 และป้อม O-O',
    );

    const english = 'Move Qh5+ targets ♞ (Knight) and ♟ on f7.';
    expect(annotatePieceGlyphs(english, 'en')).toBe(
      'Move Qh5+ targets ♞ (Knight) and ♟ (Pawn) on f7.',
    );
  });

  it('annotates full parsed move responses and streaming partials', () => {
    const partial = extractPartialAnalysis(
      '{"quality":"good","shortSummary":"คุณเอา ♘ ออกมาคุมกลาง',
      'th',
    );
    expect(partial).toEqual({
      quality: 'good',
      shortSummary: 'คุณเอา ♘ (ม้า) ออกมาคุมกลาง',
    });

    const parsed = parseAIResponse(
      JSON.stringify({
        quality: 'inaccuracy',
        shortSummary: 'Your ♗ is passive here',
        warning: 'Watch the ♛ on h4',
        coachAdvice: 'Check what your ♜ controls next.',
        focusSquares: ['h4'],
        tags: ['tempo'],
        botReplySan: 'Qh4',
        botReplyExplanation: 'The ♛ targets f2.',
      }),
      'en',
    );

    expect(parsed.shortSummary).toBe('Your ♗ (Bishop) is passive here');
    expect(parsed.fullExplanation).toBe('Your ♗ (Bishop) is passive here');
    expect(parsed.warning).toBe('Watch the ♛ (Queen) on h4');
    expect(parsed.coachAdvice).toBe('Check what your ♜ (Rook) controls next.');
    expect(parsed.botReplyExplanation).toBe('The ♛ (Queen) targets f2.');
  });
});
