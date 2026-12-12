import { describe, expect, it } from 'vitest';

import {
  buildFollowUpPrompt,
  buildGameStoryPrompt,
  buildMoveAnalysisPrompt,
  getSystemPrompt,
} from '@/ai/prompts';
import type { MoveNode } from '@/types/chess';

describe('coach prompts', () => {
  it('frames move analysis as coaching instead of direct move output', () => {
    const systemPrompt = getSystemPrompt('intermediate', 'en');
    const movePrompt = buildMoveAnalysisPrompt({
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      afterBotFen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      moveHistorySan: ['e4', 'e5'],
      lastMoveSan: 'e4',
      lastMoveUci: 'e2e4',
      playerColor: 'w',
      evalBefore: 0,
      evalAfter: 20,
      stockfishBestMove: 'e4',
      stockfishBestLine: ['e4', 'e5'],
      coachLevel: 'intermediate',
      coachLanguage: 'en',
      context: 'opening',
      openingName: 'King Pawn',
      botReplySan: 'e5',
      botReplyUci: 'e7e5',
    });

    expect(systemPrompt).toContain('Teach the player how to think');
    expect(systemPrompt).toContain('Do NOT reveal a direct next move');
    expect(systemPrompt).toContain('"betterMove": null');
    expect(systemPrompt).toContain('"coachAdvice" must be a thinking cue');
    expect(systemPrompt).toContain('♘ (Knight)');
    expect(movePrompt).toContain('Eval: 0.00 → +0.20');
    expect(movePrompt).toContain('Engine principal variation: e4 e5');
    expect(movePrompt).toContain('Current FEN after bot reply: rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2');
    expect(movePrompt).toContain('Verified board facts:');
    expect(movePrompt).toContain('Do not tell the user the exact move to play next');
    expect(movePrompt).toContain("Cover the bot's idea too");
    expect(movePrompt).not.toContain('Recurring habits from past games:');

    const promptWithMemory = buildMoveAnalysisPrompt({
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      moveHistorySan: ['e4'],
      lastMoveSan: 'e4',
      lastMoveUci: 'e2e4',
      playerColor: 'w',
      evalBefore: 0,
      evalAfter: 20,
      stockfishBestMove: 'e4',
      stockfishBestLine: ['e4'],
      coachLevel: 'intermediate',
      coachLanguage: 'en',
      context: 'opening',
      openingName: 'King Pawn',
      coachMemoryNotes: ['Tactical safety (3x): Watch undefended pieces before pushing forward.'],
    });
    expect(promptWithMemory).toContain('Recurring habits from past games:');
    expect(promptWithMemory).toContain('Tactical safety (3x)');

    const fastThaiSystem = getSystemPrompt('beginner', 'th', 'fast');
    expect(fastThaiSystem).toContain('♙ (เบี้ย)');
    expect(fastThaiSystem).toContain('lean schema');
    expect(fastThaiSystem).toContain('Teach the player how to think');
    expect(fastThaiSystem).not.toContain('"fullExplanation":');
  });

  it('omits empty eval/engine lines when unavailable and grounds follow-up prompts in board facts', () => {
    const movePromptWithoutEval = buildMoveAnalysisPrompt({
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      moveHistorySan: ['e4'],
      lastMoveSan: 'e4',
      lastMoveUci: 'e2e4',
      playerColor: 'w',
      evalBefore: null,
      evalAfter: null,
      stockfishBestMove: null,
      stockfishBestLine: null,
      coachLevel: 'beginner',
      coachLanguage: 'en',
      context: 'opening',
      openingName: null,
    });

    expect(movePromptWithoutEval).not.toContain('Eval:');
    expect(movePromptWithoutEval).not.toContain('Top engine choices:');

    const followUp = buildFollowUpPrompt('Is my e4 pawn safe?', {
      fen: 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      moveHistory: ['e4', 'd5'],
      language: 'th',
    });

    expect(followUp).toContain('Verified board facts:');
    expect(followUp).toContain('e4 pawn');
    expect(followUp).toContain('ตอบเป็นภาษาไทยแบบเป็นกันเอง');
  });

  it('builds deep game-review context from the full move history', () => {
    const moves: MoveNode[] = [
      moveNode(1, 'e4', 'w', 'e2e4', 'start', 0, 20, 20, 'good'),
      moveNode(2, 'Qh5?', 'w', 'd1h5', 'mid', 10, -120, -130, 'mistake'),
      moveNode(3, 'Qxf7#', 'w', 'h5f7', 'mate', 900, 1000, 100, 'brilliant'),
    ];
    const prompt = buildGameStoryPrompt(moves, {
      botStrength: 12,
      language: 'en',
      playerColor: 'w',
      result: 'win',
    });

    expect(prompt).toContain('Player color: White');
    expect(prompt).toContain('Result: win');
    expect(prompt).toContain('Bot strength: 12');
    expect(prompt).toContain('Move 1 (White): e4');
    expect(prompt).toContain('Move 2 (White): Qh5?');
    expect(prompt).toContain('Move 3 (White): Qxf7#');
    expect(prompt).toContain('Eval before: 0.00');
    expect(prompt).toContain('Eval after: -1.20');
    expect(prompt).toContain('Eval change: -1.30');
    expect(prompt).toContain('Final FEN: mate');
    expect(prompt).toContain('keyMoves: choose 4-8 concrete moves');
    expect(prompt).toContain('playerWeaknesses: 3-5 trainable habits');

    const thaiPrompt = buildGameStoryPrompt(moves, {
      language: 'th',
      playerColor: 'w',
      result: 'win',
    });
    expect(thaiPrompt).toContain('ตอบเป็นภาษาไทยแบบเป็นกันเอง');
  });
});

function moveNode(
  moveNumber: number,
  san: string,
  player: 'w' | 'b',
  uci: string,
  fen: string,
  evalBefore: number | null,
  evalAfter: number | null,
  evalChange: number | null,
  quality: MoveNode['quality'],
): MoveNode {
  return {
    moveNumber,
    san,
    uci,
    fen,
    player,
    evalBefore,
    evalAfter,
    evalChange,
    quality,
    aiCommentary: null,
    aiShortCommentary: null,
    stockfishBestMove: null,
    stockfishBestLine: null,
    variations: [],
    timestamp: 1,
  };
}
