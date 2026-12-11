import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';

import { extractPositionFacts, formatPositionFacts } from '@/ai/positionFacts';

describe('positionFacts', () => {
  it('extracts accurate facts for the starting position', () => {
    const facts = extractPositionFacts(new Chess().fen(), 'w');

    expect(facts).toEqual({
      sideToMove: 'White',
      inCheck: false,
      isCheckmate: false,
      isDraw: false,
      materialDiffWhite: 0,
      castlingRights: 'White: KQ, Black: kq',
      undefendedAttackedWhite: [],
      undefendedAttackedBlack: [],
      playerAttackedPieces: [],
    });

    const formatted = formatPositionFacts(facts!);
    expect(formatted).toContain('Side to move: White');
    expect(formatted).toContain('Material: Equal');
    expect(formatted).toContain('Castling: White: KQ, Black: kq');
  });

  it('distinguishes undefended hanging pieces from defended attacked pieces', () => {
    const undefended = new Chess();
    undefended.move('e4');
    undefended.move('d5');
    const undefendedFacts = extractPositionFacts(undefended.fen(), 'w');

    expect(undefendedFacts?.undefendedAttackedWhite).toEqual(['e4 pawn']);
    expect(undefendedFacts?.playerAttackedPieces).toEqual(['e4 pawn (undefended)']);

    const defended = new Chess();
    defended.move('e4');
    defended.move('d5');
    defended.move('Nc3');
    const defendedFacts = extractPositionFacts(defended.fen(), 'w');

    expect(defendedFacts?.undefendedAttackedWhite).toEqual([]);
    expect(defendedFacts?.playerAttackedPieces).toEqual(['e4 pawn (defended)']);
  });

  it('captures check status and material advantage accurately', () => {
    const chess = new Chess('4k3/8/8/8/8/8/4Q3/4K3 b - - 0 1');
    const facts = extractPositionFacts(chess.fen(), 'b');

    expect(facts?.inCheck).toBe(true);
    expect(facts?.materialDiffWhite).toBe(9);
    expect(facts?.castlingRights).toBe('White: none, Black: none');

    const formatted = formatPositionFacts(facts!);
    expect(formatted).toContain('Status: In check');
    expect(formatted).toContain('Material: White +9');
  });

  it('returns null gracefully on invalid FEN strings', () => {
    expect(extractPositionFacts('startpos')).toBeNull();
    expect(extractPositionFacts('invalid-fen-string')).toBeNull();
  });
});
