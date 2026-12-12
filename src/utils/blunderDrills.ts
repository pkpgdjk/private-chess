import { Chess } from 'chess.js';

import type { TacticalPuzzle } from '@/constants/puzzles';
import type { SavedGame } from '@/types/chess';

const START_FEN = new Chess().fen();
const MAX_BLUNDER_DRILLS = 12;

function toUciFromSan(fen: string, san: string): string | null {
  try {
    const chess = new Chess(fen);
    const move = chess.move(san);
    if (!move) {
      return null;
    }
    return `${move.from}${move.to}${move.promotion ?? ''}`;
  } catch {
    return null;
  }
}

function getPlayerCentipawnDrop(
  evalBefore: number | null,
  evalAfter: number | null,
  player: 'w' | 'b',
): number {
  if (evalBefore === null || evalAfter === null) {
    return 0;
  }
  return player === 'w' ? evalBefore - evalAfter : evalAfter - evalBefore;
}

export function extractBlunderDrills(games: SavedGame[]): TacticalPuzzle[] {
  const seenFens = new Set<string>();
  const drills: TacticalPuzzle[] = [];

  for (const game of games) {
    const history = game.moveHistory;
    for (let index = 0; index < history.length; index += 1) {
      const move = history[index];
      if (move.player !== game.playerColor || !move.stockfishBestMove) {
        continue;
      }

      if (move.stockfishBestMove === move.san) {
        continue;
      }

      const cpDrop = getPlayerCentipawnDrop(move.evalBefore, move.evalAfter, move.player);
      const isFlagged =
        move.quality === 'blunder' ||
        move.quality === 'mistake' ||
        cpDrop >= 180;

      if (!isFlagged) {
        continue;
      }

      const beforeFen = index > 0 ? history[index - 1].fen : START_FEN;
      if (seenFens.has(beforeFen)) {
        continue;
      }

      const bestUci = toUciFromSan(beforeFen, move.stockfishBestMove);
      if (!bestUci) {
        continue;
      }

      seenFens.add(beforeFen);
      const dropLabel = cpDrop > 0 ? ` (-${(cpDrop / 100).toFixed(1)} pawns)` : '';

      drills.push({
        id: `blunder-${game.id}-${index + 1}`,
        title: `Move ${move.moveNumber}: Instead of ${move.san}`,
        titleTh: `ตาที่ ${move.moveNumber}: แก้มือจาก ${move.san}`,
        theme: 'blunder',
        difficulty: cpDrop >= 300 || move.quality === 'blunder' ? 'hard' : 'medium',
        fen: beforeFen,
        solution: [bestUci],
        hint: `You played ${move.san}${dropLabel}. Look for the strongest engine resource instead.`,
        hintTh: `ในเกมคุณเดิน ${move.san}${dropLabel} — ลองหาตาที่แข็งกว่านั้น`,
        explanation: `Stockfish preferred ${move.stockfishBestMove} over ${move.san}.`,
        explanationTh: `Stockfish แนะนำตา ${move.stockfishBestMove} แทน ${move.san}${dropLabel}`,
        sourceGameId: game.id,
      });

      if (drills.length >= MAX_BLUNDER_DRILLS) {
        return drills;
      }
    }
  }

  return drills;
}
