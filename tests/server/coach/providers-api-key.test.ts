import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { askFollowUpWithAnthropic } from '@/server/ai/anthropic';
import { CoachProviderError } from '@/server/ai/errors';
import {
  analyzeGameWithGemini,
  analyzeMoveWithGemini,
  askFollowUpWithGemini,
} from '@/server/ai/gemini';
import { askFollowUpWithOpenAI } from '@/server/ai/openai';
import {
  analyzeGameServer,
  analyzeMoveServer,
  askFollowUpServer,
} from '@/server/ai/providers';
import type { AnalysisRequestExtended, MoveNode } from '@/types/chess';

describe('server AI providers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the explicit user OpenAI key for provider requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ output_text: 'Look for checks.' }), {
        status: 200,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await askFollowUpWithOpenAI({
      apiKey: 'sk-user-openai',
      question: 'What should I do?',
      context: { fen: 'startpos', moveHistory: [], language: 'en' },
      model: 'gpt-mini',
      effort: 'low',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer sk-user-openai',
        }),
      }),
    );
  });

  it('uses the explicit user Anthropic key for provider requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ content: [{ type: 'text', text: 'Develop pieces.' }] }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await askFollowUpWithAnthropic({
      apiKey: 'sk-user-anthropic',
      question: 'What should I do?',
      context: { fen: 'startpos', moveHistory: [], language: 'en' },
      model: 'haiku',
      effort: 'low',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-api-key': 'sk-user-anthropic',
        }),
      }),
    );
  });

  it('sends Gemini REST requests with header key, thinkingConfig, no temperature, and skips thought parts', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: 'internal chain of thought', thought: true },
                  { text: 'Control the d4 square and watch your undefended pawn.' },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const reply = await askFollowUpWithGemini({
      apiKey: 'AIza-secret-gemini-key',
      question: 'What threatens me?',
      context: {
        fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
        moveHistory: ['e4'],
        language: 'th',
      },
      model: 'gemini-hydrogen',
      effort: 'medium',
    });

    expect(reply).toBe('Control the d4 square and watch your undefended pawn.');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent');
    expect(url).not.toContain('AIza-secret-gemini-key');
    expect(init.headers).toEqual(
      expect.objectContaining({
        'x-goog-api-key': 'AIza-secret-gemini-key',
      }),
    );

    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.systemInstruction).toEqual({
      parts: [{ text: 'You are an expert chess coach. Answer concisely in plain text.' }],
    });

    const generationConfig = body.generationConfig as Record<string, unknown>;
    expect(generationConfig.thinkingConfig).toEqual({
      thinkingLevel: 'MEDIUM',
      includeThoughts: false,
    });
    expect(generationConfig).not.toHaveProperty('temperature');
    expect(generationConfig).not.toHaveProperty('topP');
    expect(generationConfig).not.toHaveProperty('topK');
    expect(generationConfig).not.toHaveProperty('responseMimeType');
  });

  it('maps Gemini model tiers, uses structured JSON schema for move & game review, and dispatches via providers.ts', async () => {
    const moveAnalysisJson = JSON.stringify({
      quality: 'good',
      shortSummary: 'เปิดเกมดี คุมกลางกระดานได้',
      fullExplanation: 'คุณดันเบี้ย ♙ ออกมากลางกระดานได้ดี เปิดทางให้ ♗ และ ♕ ขยับต่อ',
      warning: null,
      betterMove: null,
      betterMoveExplanation: null,
      strategicConcepts: ['center-control'],
      coachAdvice: 'ดูว่าคู่แข่งจะโต้กลางกระดานตรงไหนก่อนเดินตาต่อไป',
      focusSquares: ['e4', 'd5'],
      tags: ['center-control'],
      botReplySan: 'e5',
      botReplyExplanation: 'บอทสวนกลางทันทีเพื่อไม่ให้คุณคุมคนเดียว',
    });

    const gameStoryJson = JSON.stringify({
      title: 'เปิดเกมแม่น กลางเกมต้องระวังตัวหลวม',
      phases: [
        {
          phase: 'opening',
          summary: 'เปิดเกมคุมกลางกระดานได้ดีและเอาหมากออกมาช่วยกันเป็นระบบ ไม่มีหมากติดขัดในช่วงแรกเลย',
          keyMoves: [
            {
              moveNumber: 1,
              san: 'e4',
              explanation: 'เปิดกลางกระดานทันทีและเปิดทางให้หมากหลังออกมาช่วยสู้ในตาถัดไป',
            },
            {
              moveNumber: 2,
              san: 'Nf3',
              explanation: 'นำ ♘ ออกมาคุมกลางพร้อมโจมตี ♟ ของบอทตรง e5 บังคับให้บอทต้องป้องกัน',
            },
          ],
        },
      ],
      overallAdvice: 'ก่อนเดินทุกตาให้เช็กว่าบอทมีตาเช็กหรือตากินอะไรบ้าง และหมากเราตัวไหนยังไม่มีตัวช่วยป้องกันอยู่บนกระดาน',
      playerStrengths: ['เปิดกลางกระดานได้เร็ว', 'พัฒนาหมากเล็กอย่างต่อเนื่อง'],
      playerWeaknesses: ['ต้องเช็กตัวหลวมก่อนเดิน', 'ควรอ่านแผนโต้ของบอทล่วงหน้า'],
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: moveAnalysisJson }] } }] }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: gameStoryJson }] } }] }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Keep your knight protected.' }] } }] }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const moveReq: AnalysisRequestExtended = {
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      afterBotFen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      moveHistorySan: ['e4', 'e5'],
      lastMoveSan: 'e4',
      lastMoveUci: 'e2e4',
      playerColor: 'w',
      evalBefore: 0,
      evalAfter: 20,
      stockfishBestMove: null,
      stockfishBestLine: null,
      coachLevel: 'intermediate',
      coachLanguage: 'th',
      coachProvider: 'gemini',
      coachModel: 'gemini-flash',
      coachEffort: 'low',
      context: 'opening',
      openingName: null,
      botReplySan: 'e5',
      botReplyUci: 'e7e5',
    };

    const moveResult = await analyzeMoveServer(moveReq, 'AIza-test');
    expect(moveResult.quality).toBe('good');
    expect(moveResult.focusSquares).toEqual(['e4', 'd5']);

    const moveCall = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(moveCall[0]).toContain('/models/gemini-3.8-flash:generateContent');
    const moveGenConfig = JSON.parse(String(moveCall[1].body)).generationConfig;
    expect(moveGenConfig.responseMimeType).toBe('application/json');
    expect(moveGenConfig.responseJsonSchema).toBeDefined();
    expect(moveGenConfig.thinkingConfig).toEqual({
      thinkingLevel: 'LOW',
      includeThoughts: false,
    });

    const sampleMoves: MoveNode[] = [
      {
        moveNumber: 1,
        san: 'e4',
        uci: 'e2e4',
        fen: moveReq.fen,
        player: 'w',
        evalBefore: 0,
        evalAfter: 20,
        evalChange: 20,
        quality: 'good',
        aiCommentary: null,
        aiShortCommentary: null,
        stockfishBestMove: null,
        stockfishBestLine: null,
        variations: [],
        timestamp: 1,
      },
    ];

    const storyResult = await analyzeGameServer({
      apiKey: 'AIza-test',
      provider: 'gemini',
      model: 'gemini-neon',
      effort: 'high',
      language: 'th',
      moveHistory: sampleMoves,
      playerColor: 'w',
      result: 'win',
    });
    expect(storyResult.phases[0].keyMoves).toHaveLength(2);

    const storyCall = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(storyCall[0]).toContain('/models/gemini-4-neon:generateContent');
    const storyGenConfig = JSON.parse(String(storyCall[1].body)).generationConfig;
    expect(storyGenConfig.responseMimeType).toBe('application/json');
    expect(storyGenConfig.thinkingConfig).toEqual({
      thinkingLevel: 'HIGH',
      includeThoughts: false,
    });

    const followUp = await askFollowUpServer({
      apiKey: 'AIza-test',
      provider: 'gemini',
      model: 'gemini-hydrogen',
      effort: 'low',
      question: 'Should I castle?',
      context: { fen: moveReq.afterBotFen!, moveHistory: ['e4', 'e5'], language: 'en' },
    });
    expect(followUp).toBe('Keep your knight protected.');
  });

  it('maps Gemini missing key, 401/403 auth_failed, 429 rate_limited, and thought-only upstream errors', async () => {
    await expect(
      analyzeMoveWithGemini(
        {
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
          coachProvider: 'gemini',
          coachModel: 'gemini-hydrogen',
          coachEffort: 'low',
          context: 'opening',
          openingName: null,
        },
        null,
      ),
    ).rejects.toMatchObject({ code: 'missing_config' });

    const fetchAuthFail = vi.fn().mockResolvedValue(new Response('{}', { status: 403 }));
    vi.stubGlobal('fetch', fetchAuthFail);
    await expect(
      askFollowUpWithGemini({
        apiKey: 'bad-key',
        question: 'Test',
        context: { fen: 'startpos', moveHistory: [] },
        model: 'gemini-hydrogen',
        effort: 'low',
      }),
    ).rejects.toMatchObject({ code: 'auth_failed' } satisfies Partial<CoachProviderError>);

    const fetchRateLimit = vi.fn().mockResolvedValue(new Response('{}', { status: 429 }));
    vi.stubGlobal('fetch', fetchRateLimit);
    await expect(
      askFollowUpWithGemini({
        apiKey: 'key',
        question: 'Test',
        context: { fen: 'startpos', moveHistory: [] },
        model: 'gemini-flash',
        effort: 'low',
      }),
    ).rejects.toMatchObject({ code: 'rate_limited' });

    const fetchThoughtOnly = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'secret', thought: true }] } }],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchThoughtOnly);
    await expect(
      analyzeGameWithGemini([], {
        apiKey: 'key',
        model: 'gemini-neon',
        effort: 'low',
        language: 'en',
      }),
    ).rejects.toMatchObject({ code: 'upstream' });
  });
});

