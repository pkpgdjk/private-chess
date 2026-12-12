import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';

import { getOpeningName } from '@/constants/openings';
import { TACTICAL_PUZZLES } from '@/constants/puzzles';
import type { MoveNode, SavedGame } from '@/types/chess';
import { extractBlunderDrills } from '@/utils/blunderDrills';

describe('tactics puzzles, blunder drills, and opening book', () => {
  it('validates every tactical puzzle FEN and solution move sequence with chess.js', () => {
    expect(TACTICAL_PUZZLES.length).toBeGreaterThanOrEqual(14);

    for (const puzzle of TACTICAL_PUZZLES) {
      const chess = new Chess(puzzle.fen);
      expect(puzzle.solution.length).toBeGreaterThan(0);

      for (const uci of puzzle.solution) {
        const move = chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          ...(uci[4] ? { promotion: uci[4] as 'q' | 'r' | 'b' | 'n' } : {}),
        });
        expect(move, `${puzzle.id} failed legal move ${uci}`).not.toBeNull();
      }

      if (puzzle.theme === 'mate') {
        expect(chess.isCheckmate(), `${puzzle.id} should end in checkmate`).toBe(true);
      }
    }
  });

  it('extracts deduplicated blunder drills from saved games using Stockfish best moves', () => {
    const startChess = new Chess();
    const startFen = startChess.fen();
    startChess.move('e4');
    const afterE4 = startChess.fen();
    startChess.move('e5');
    const afterE5 = startChess.fen();
    startChess.move('Qh5');
    const afterQh5 = startChess.fen();
    startChess.move('g6');
    const afterG6 = startChess.fen();

    const makeNode = (
      moveNumber: number,
      san: string,
      uci: string,
      fen: string,
      player: 'w' | 'b',
      overrides: Partial<MoveNode> = {},
    ): MoveNode => ({
      moveNumber,
      san,
      uci,
      fen,
      player,
      evalBefore: 0,
      evalAfter: 0,
      evalChange: 0,
      quality: 'good',
      aiCommentary: null,
      aiShortCommentary: null,
      stockfishBestMove: null,
      stockfishBestLine: null,
      variations: [],
      timestamp: 1000,
      ...overrides,
    });

    const game: SavedGame = {
      id: 'game-drill-1',
      date: 2000,
      pgn: '1. e4 e5 2. Qh5 g6',
      result: 'loss',
      playerColor: 'b',
      botStrength: 10,
      coachMessages: '',
      moveHistory: [
        makeNode(1, 'e4', 'e2e4', afterE4, 'w'),
        makeNode(1, 'e5', 'e7e5', afterE5, 'b', { stockfishBestMove: 'e5', quality: 'good' }),
        makeNode(2, 'Qh5', 'd1h5', afterQh5, 'w'),
        makeNode(2, 'g6', 'g7g6', afterG6, 'b', {
          evalBefore: -20,
          evalAfter: 480,
          evalChange: 500,
          quality: 'blunder',
          stockfishBestMove: 'Nc6',
        }),
      ],
    };

    const drills = extractBlunderDrills([game, { ...game, id: 'game-drill-dup' }]);
    expect(drills).toHaveLength(1);
    expect(drills[0]).toMatchObject({
      theme: 'blunder',
      difficulty: 'hard',
      fen: afterQh5,
      solution: ['b8c6'],
      sourceGameId: 'game-drill-1',
    });
    expect(startFen).toBeTruthy();
  });

  it('recognizes expanded openings cleanly by longest prefix', () => {
    expect(getOpeningName(['d4', 'd5', 'c4', 'e6'])).toBe("Queen's Gambit Declined");
    expect(getOpeningName(['d4', 'd5', 'Bf4', 'Nf6'])).toBe('London System');
    expect(getOpeningName(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'])).toBe(
      'Sicilian Defense: Najdorf',
    );
    expect(getOpeningName(['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6'])).toBe(
      "King's Indian Defense",
    );
    expect(getOpeningName(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5'])).toBe(
      'Italian Game: Fried Liver Attack',
    );
  });
});
