import { describe, expect, it } from 'vitest';

import { detectObviousBlunder, getMoveQuality } from '@/engine/chessLogic';
import { chooseFallbackBotMove } from '@/engine/fallbackBot';
import {
  mapStrengthToStockfishConfig,
  normalizeUciScoreToWhiteCp,
  parseUciInfoLine,
} from '@/engine/stockfishAnalyzer';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4_FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

describe('stockfish UCI parser and centipawn scoring', () => {
  it('normalizes Stockfish side-to-move centipawn and mate scores to White POV', () => {
    expect(normalizeUciScoreToWhiteCp('cp', 42, 'w')).toBe(42);
    expect(normalizeUciScoreToWhiteCp('cp', -135, 'w')).toBe(-135);
    expect(normalizeUciScoreToWhiteCp('cp', 42, 'b')).toBe(-42);
    expect(normalizeUciScoreToWhiteCp('cp', -135, 'b')).toBe(135);

    expect(normalizeUciScoreToWhiteCp('mate', 2, 'w')).toBe(9980);
    expect(normalizeUciScoreToWhiteCp('mate', 2, 'b')).toBe(-9980);
    expect(normalizeUciScoreToWhiteCp('mate', -2, 'b')).toBe(9980);
    expect(normalizeUciScoreToWhiteCp('mate', 0, 'w')).toBe(-10000);
    expect(normalizeUciScoreToWhiteCp('mate', 0, 'b')).toBe(10000);
  });

  it('parses UCI info lines, skips aspiration bounds, and converts PV lines to SAN', () => {
    const parsedWhite = parseUciInfoLine(
      'info depth 12 seldepth 16 multipv 1 score cp 35 nodes 12345 nps 50000 pv e2e4 e7e5 g1f3',
      START_FEN,
    );
    expect(parsedWhite).toEqual({
      depth: 12,
      multipv: 1,
      evalCp: 35,
      pvUci: ['e2e4', 'e7e5', 'g1f3'],
      pvSan: ['e4', 'e5', 'Nf3'],
    });

    const parsedBlack = parseUciInfoLine(
      'info depth 10 multipv 2 score cp -40 pv e7e5 g1f3',
      AFTER_E4_FEN,
    );
    expect(parsedBlack).toEqual({
      depth: 10,
      multipv: 2,
      evalCp: 40,
      pvUci: ['e7e5', 'g1f3'],
      pvSan: ['e5', 'Nf3'],
    });

    expect(
      parseUciInfoLine('info depth 11 score cp 90 upperbound pv e2e4', START_FEN),
    ).toBeNull();
  });

  it('classifies White-POV centipawn swings cleanly', () => {
    expect(getMoveQuality(20, 20, 'w')).toBe('good');
    expect(getMoveQuality(30, -30, 'w')).toBe('inaccuracy');
    expect(getMoveQuality(30, -140, 'w')).toBe('mistake');
    expect(getMoveQuality(30, -320, 'w')).toBe('blunder');
    expect(getMoveQuality(0, 200, 'w')).toBe('brilliant');
    expect(getMoveQuality(100, -80, 'b')).toBe('brilliant');
    expect(getMoveQuality(-50, 300, 'b')).toBe('blunder');
  });

  it('maps bot strength presets 1..20 cleanly with safe clamping', () => {
    expect(mapStrengthToStockfishConfig(0)).toEqual({
      skillLevel: 0,
      depthLimit: 3,
      movetimeMs: 168,
    });
    expect(mapStrengthToStockfishConfig(1)).toEqual({
      skillLevel: 0,
      depthLimit: 3,
      movetimeMs: 168,
    });
    expect(mapStrengthToStockfishConfig(4)).toEqual({
      skillLevel: 4,
      depthLimit: 5,
      movetimeMs: 252,
    });
    expect(mapStrengthToStockfishConfig(10)).toEqual({
      skillLevel: 11,
      depthLimit: 9,
      movetimeMs: 420,
    });
    expect(mapStrengthToStockfishConfig(15)).toEqual({
      skillLevel: 16,
      depthLimit: 12,
      movetimeMs: 560,
    });
    expect(mapStrengthToStockfishConfig(20)).toEqual({
      skillLevel: 20,
      depthLimit: 15,
      movetimeMs: 700,
    });
    expect(mapStrengthToStockfishConfig(99)).toEqual({
      skillLevel: 20,
      depthLimit: 15,
      movetimeMs: 700,
    });
  });

  it('chooses sound tactical moves with the alpha-beta fallback bot engine', () => {
    // Takes hanging White Queen on d4.
    expect(
      chooseFallbackBotMove('rnb1kbnr/pppp1ppp/8/4p3/3QP3/8/PPP2PPP/RNB1KBNR b KQkq - 0 3', 10)?.uci,
    ).toBe('e5d4');

    // Finds back-rank checkmate in one.
    expect(
      chooseFallbackBotMove('3r2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1', 10)?.uci,
    ).toBe('d8d1');

    // Captures undefended Knight on g5 against Fried Liver attempt.
    expect(
      chooseFallbackBotMove('r1bqk1nr/pppp1ppp/2n5/2b1p1N1/2B1P3/8/PPPP1PPP/RNBQK2R b KQkq - 5 4', 10)?.uci,
    ).toBe('d8g5');

    // Defends e5 soundly after 1. e4 e5 2. Qh5 without blundering g7-g6 or d7-d5.
    const scholersDefense = chooseFallbackBotMove(
      'rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2',
      10,
    );
    expect(['b8c6', 'd8e7', 'd8f6']).toContain(scholersDefense?.uci);

    // Punishes 2...d5 against 2. Qh5 with Qxe5+.
    expect(
      chooseFallbackBotMove('rnbqkbnr/ppp2ppp/8/3pp2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq d6 0 3', 10)?.uci,
    ).toBe('h5e5');

    // Rejects invalid and checkmated FENs safely.
    expect(chooseFallbackBotMove('invalid-fen', 10)).toBeNull();
    expect(chooseFallbackBotMove('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3', 10)).toBeNull();
  });

  it('detects obvious hung pieces and mate-in-one blunders safely', () => {
    // 1. e4 e5 2. Qh5 g6 -> Queen moving into attacked square h6 or e5 is flagged, e.g. 2... Nc6 3. Qd5? or 1. e4 d5? (2. Qh5? no pawn on g6 yet); test Qc4 vs Nc6? Better: 1. e4 e5 2. Qh5 Nc6 3. Qxf7+? No, White Queen is captured by King if undefended!
    expect(detectObviousBlunder('r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3', 'h5', 'e5')).toEqual({
      isBlunder: true,
      reason: 'hung-moved-piece',
      pieceType: 'q',
    });

    // Fool's mate setup: 1. f3 e5 2. g4 allows ...Qh4# mate-in-one.
    expect(detectObviousBlunder('rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2', 'g2', 'g4')).toEqual({
      isBlunder: true,
      reason: 'mate-in-one',
    });

    // Safe development 1. e4 e5 2. Nf3.
    expect(detectObviousBlunder('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'g1', 'f3')).toEqual({
      isBlunder: false,
      reason: null,
    });
  });
});
