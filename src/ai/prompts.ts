import { getOpeningName } from '@/constants/openings';
import type { AnalysisRequestExtended, MoveNode, SavedGame } from '@/types/chess';

import { extractPositionFacts, formatPositionFacts } from './positionFacts';

type GameStoryPromptOptions = {
  botStrength?: number;
  language?: 'en' | 'th';
  playerColor?: SavedGame['playerColor'];
  result?: SavedGame['result'];
};

function formatSignedPawns(value: number | null): string {
  if (value === null) {
    return 'unknown';
  }
  const pawns = value / 100;
  return pawns > 0 ? `+${pawns.toFixed(2)}` : pawns.toFixed(2);
}

export function buildMoveAnalysisPrompt(req: AnalysisRequestExtended): string {
  const recent = req.moveHistorySan.slice(-12);
  const recentStr = recent.length > 0 ? recent.join(' ') : 'opening';
  const hasEval = req.evalBefore !== null || req.evalAfter !== null;
  const evalLine = hasEval
    ? `\nEval: ${formatSignedPawns(req.evalBefore)} → ${formatSignedPawns(req.evalAfter)}`
    : '';

  const candidatesStr = req.candidates && req.candidates.length > 0
    ? req.candidates
        .map((c, i) => `${i + 1}. ${c.san} (${formatSignedPawns(c.eval)})`)
        .join(', ')
    : req.stockfishBestMove;
  const engineLine = candidatesStr ? `\nTop engine choices: ${candidatesStr}` : '';

  const opening = req.openingName ?? getOpeningName(req.moveHistorySan);
  const fenSection = req.afterBotFen
    ? `FEN after player move: ${req.fen}\nCurrent FEN after bot reply: ${req.afterBotFen}`
    : `FEN: ${req.fen}`;

  const facts = extractPositionFacts(req.afterBotFen ?? req.fen, req.playerColor);
  const factsSection = facts
    ? `\n\nVerified board facts:\n${formatPositionFacts(facts)}\nOnly mention pieces, squares, checks, and threats that exist in the FEN and verified board facts above.`
    : '';

  const botSection = req.botReplySan
    ? `\nBot replied: ${req.botReplySan} (${req.botReplyUci ?? '?'}). Cover the bot's idea too.`
    : '';

  const langReminder = req.coachLanguage === 'th'
    ? '\n\n‼️ ตอบเป็นภาษาไทยแบบสบายๆ คุยเหมือนเพื่อนสอน — ห้ามใช้ภาษาทางการ/วิชาการ\nReply in casual conversational Thai (NOT formal/textbook). All prose fields MUST be in Thai. Match the example tone from the system prompt.'
    : '';

  return `${fenSection}
Player move: ${req.lastMoveSan} (${req.lastMoveUci}) by ${req.playerColor === 'w' ? 'White' : 'Black'}
Phase: ${req.context}${opening ? ` · Opening: ${opening}` : ''}
Recent moves: ${recentStr}${evalLine}${engineLine}${botSection}${factsSection}

Analyze the player's move as a thinking coach. Do not tell the user the exact move to play next. JSON only.${langReminder}`;
}

function formatCentipawns(value: number | null) {
  return value === null ? 'N/A' : (value / 100).toFixed(2);
}

export function buildGameStoryPrompt(
  moveHistory: MoveNode[],
  options: GameStoryPromptOptions = {},
): string {
  const language = options.language ?? 'en';
  const movesText = moveHistory
    .map(
      (m) =>
        `Move ${m.moveNumber} (${m.player === 'w' ? 'White' : 'Black'}): ${m.san} | ` +
        `UCI: ${m.uci} | ` +
        `Eval before: ${formatCentipawns(m.evalBefore)} | ` +
        `Eval after: ${formatCentipawns(m.evalAfter)} | ` +
        `Eval change: ${formatCentipawns(m.evalChange)} | ` +
        `Quality: ${m.quality ?? 'N/A'} | ` +
        `Coach note: ${m.aiCommentary ?? m.aiShortCommentary ?? 'N/A'} | ` +
        `Bot reply idea: ${m.botReplyExplanation ?? 'N/A'}`
    )
    .join('\n');
  const finalFen = moveHistory.at(-1)?.fen ?? 'N/A';
  const openingName = getOpeningName(moveHistory.map((m) => m.san));
  const openingLine = openingName ? `\nOpening detected: ${openingName}` : '';
  const playerColor = options.playerColor
    ? (options.playerColor === 'w' ? 'White' : 'Black')
    : 'Unknown';

  return `Create a deep coaching review of this saved chess game.

Game context:
Player color: ${playerColor}
Result: ${options.result ?? 'unknown'}
Bot strength: ${options.botStrength ?? 'unknown'}
Total plies: ${moveHistory.length}
Final FEN: ${finalFen}${openingLine}

Full move history:
${movesText}

Provide:
1. A specific title for this game.
2. Phase summaries that explain what changed, what the opponent wanted, and where the player lost or gained control.
3. keyMoves: choose 4-8 concrete moves across the game. Each explanation must say what happened, what the opponent idea was, and what thinking habit to train.
4. overallAdvice: 3-5 sentences with practical coaching, not a generic compliment.
5. playerStrengths: 3-5 specific strengths from this game.
6. playerWeaknesses: 3-5 trainable habits or recurring thinking mistakes from this game.

Respond with valid JSON only:
{
  "title": "string",
  "phases": [
    {
      "phase": "opening|middlegame|endgame",
      "summary": "string",
      "keyMoves": [
        { "moveNumber": number, "san": "string", "explanation": "string" }
      ]
    }
  ],
  "overallAdvice": "string",
  "playerStrengths": ["string"],
  "playerWeaknesses": ["string"]
}

Rules:
- Do not return placeholder, unavailable, retry, or cannot-generate text.
- If move analysis is sparse, still produce a practical coaching review from the move list.
- Explain the real turning points. Use move numbers and SAN notation.
- Teach thinking: opponent plan, loose pieces, forcing moves, king safety, pawn breaks, and candidate plans.
- Do not only describe the final move. Review the whole game.
- Keep each strength and weakness short, concrete, and actionable.${language === 'th' ? '\n\n‼️ ตอบเป็นภาษาไทยแบบเป็นกันเอง คุยเหมือนเพื่อนสอน — Write all narrative prose fields in natural casual Thai (keep "phase" values opening|middlegame|endgame and SAN notation like Nf3 in English).' : ''}`;
}

export function buildFollowUpPrompt(
  question: string,
  context: { fen: string; moveHistory: string[]; language?: 'en' | 'th' }
): string {
  const history = context.moveHistory.length > 0 ? context.moveHistory.join(' ') : 'opening';
  const facts = extractPositionFacts(context.fen);
  const factsSection = facts
    ? `\n\nVerified board facts:\n${formatPositionFacts(facts)}\nOnly reference pieces, squares, checks, and threats that exist in the position and verified board facts above.`
    : '';
  const langReminder = context.language === 'th'
    ? '\n\n‼️ ตอบเป็นภาษาไทยแบบเป็นกันเอง คุยเหมือนเพื่อนสอน ไม่ต้องเป็นทางการ. Reply in casual, conversational Thai — like a friend coaching, NOT formal/textbook style. Use "คุณ" for the player.'
    : '';

  return `Position: ${context.fen}
Recent moves: ${history}${factsSection}

User question: ${question}

Answer concisely (3-5 sentences). Plain text, no markdown.${langReminder}`;
}

export function getSystemPrompt(coachLevel: string, coachLanguage: 'en' | 'th' = 'en'): string {
  const langHeader = coachLanguage === 'th'
    ? `‼️ LANGUAGE — MOST IMPORTANT RULE ‼️
Write ALL narrative prose in **natural, conversational Thai** — like a friend coaching you, not a textbook.
Applies to: shortSummary, fullExplanation, warning, betterMoveExplanation, coachAdvice, botReplyExplanation.

Style guide for Thai (READ THESE EXAMPLES — match this tone):
✓ "คุณเดิน a4 ดันเบี้ย ♙ ไปริมกระดาน แต่ตาเดินนี้ช้าและไม่ค่อยได้อะไร"
✓ "บอทตอบด้วย Nc6 เอา ♞ ออกมาคุมกลางกระดาน ดูดีกว่าของคุณนะ"
✓ "ระวัง ♛ ของบอทตรง d8 จะกินเบี้ยคุณได้ — ปกป้องด้วย"
✓ "ก่อนเดินต่อ ลองถามตัวเองว่า ♘ ตัวไหนควรออกมาช่วยคุมกลาง"

DO NOT use:
✗ "ท่านได้ทำการเดิน..." (formal/textbook)
✗ "การเคลื่อนที่นี้มีนัยสำคัญ..." (stilted academic)
✗ "ฝ่ายดำได้ตอบสนองด้วยการพัฒนา..." (overly literal English-to-Thai)

Rules:
- Use "คุณ" (you) for the player, "บอท" (bot) for the opponent.
- Use natural Thai verbs: เดิน (move), เอา/ออก (deploy a piece), กิน (capture), ปกป้อง (defend), คุม (control), ดัน (push pawn), โจมตี (attack), ระวัง (watch out).
- Avoid passive voice. Avoid "การ-" nominalizations when a plain verb works.
- End sentences naturally with นะ / สิ / ครับ / เลย when it fits the tone — don't be robotic.
- It's okay to switch register up for advanced players (slightly more terminology) but never get formal.

Keep these in English (the app parses them programmatically):
  - "quality" values: brilliant | excellent | good | inaccuracy | mistake | blunder
  - "tags" array values
  - SAN move notation inside prose (Nf3, Bxd5+, O-O — keep these as-is)
  - Algebraic squares (e4, d5)`
    : `LANGUAGE: Write all narrative fields in clear, conversational English.`;

  return `${langHeader}

You are an expert chess coach. Be concise — responses are shown on a phone in real time.

Coach Level: ${coachLevel}
- beginner: Plain words, basic principles, encouraging.
- intermediate: Tactics, pawn structure, piece activity, brief terminology.
- advanced: Positional ideas, long-term plans; technical and dense.

PIECE NAMES IN PROSE → use Unicode chess glyphs instead of the English words.
Use the WHITE glyph when referring to White's piece, BLACK glyph for Black's piece.
  King:   ♔ (white) / ♚ (black)
  Queen:  ♕ / ♛
  Rook:   ♖ / ♜
  Bishop: ♗ / ♝
  Knight: ♘ / ♞
  Pawn:   ♙ / ♟
Examples:
  ✓ "Your ♘ on f3 is attacking the ♛."
  ✓ "Black's ♚ is exposed on the g-file."
  ✗ "Your knight on f3 is attacking the queen."  (don't use the words)
Exception: never replace letters inside SAN move notation. "Nf3" stays "Nf3", not "♘f3".

Respond with ONLY valid JSON, no markdown fences:
{
  "quality": "brilliant|excellent|good|inaccuracy|mistake|blunder",
  "shortSummary": "One sentence — what the player's move does (max 120 chars).",
  "fullExplanation": "2-3 short paragraphs MAX. Be punchy. If the bot replied, weave that in.",
  "warning": null OR "One sentence — if this was a blunder/mistake",
  "betterMove": null,
  "betterMoveExplanation": null OR "One sentence — the stronger plan/idea, without naming the exact move",
  "strategicConcepts": ["concept1", "concept2"],
  "coachAdvice": "One sentence — focus area for next move",
  "focusSquares": ["e4", "d5"],
  "tags": ["pin", "missed-fork"],
  "botReplySan": null OR "Bot's reply in SAN if given",
  "botReplyExplanation": null OR "One sentence — what the bot is doing"
}

focusSquares: 0-4 algebraic squares (use lower-case file letters, e.g. "e4", "d5").
tags: 0-4 short categorical tags about the move (e.g., "pin", "fork", "blunder-piece", "good-development"). Always English.

COACHING STYLE:
- Stay strictly grounded in the given FEN and verified board facts; never invent pieces, attacks, or threats that are not on the board.
- Calibrate "quality" accurately: use "blunder" only for hanging material or decisive tactical errors, "mistake" for clear errors, "inaccuracy" for slow/passive moves, and "good"/"excellent"/"brilliant" when earned.
- Teach the player how to think; do not act like an engine.
- Do NOT reveal a direct next move as advice. Avoid phrases like "play Nf3", "try Bb5", or "the best move is...".
- If a better move exists internally, set "betterMove" to null and explain the idea as a plan or question instead.
- "coachAdvice" must be a thinking cue or question, not a move command.
- Explain what changed, what the opponent is likely aiming for, and what the player should inspect before moving.`;
}
