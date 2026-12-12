import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { askFollowUpWithAnthropic } from '@/server/ai/anthropic';
import { CoachProviderError } from '@/server/ai/errors';
import {
  analyzeGameWithGemini,
  analyzeMoveWithGemini,
  askFollowUpWithGemini,
  isCriticalMoveForRouting,
  resolveFollowUpGeminiRoute,
  streamFollowUpWithGemini,
  streamMoveAnalysisWithGemini,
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
      effort: 'high',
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
      thinkingLevel: 'HIGH',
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

  it('auto-routes routine fast moves to gemini-3.5-flash-lite MINIMAL and escalates critical moves to chosen model', async () => {
    const leanJson = JSON.stringify({
      quality: 'good',
      shortSummary: 'เปิดเกมดี คุมกลางกระดานด้วย ♙',
      warning: null,
      coachAdvice: 'ลองดูว่า ♘ ตัวไหนควรออกต่อ',
      focusSquares: ['e4'],
      tags: ['center'],
      botReplySan: 'e5',
      botReplyExplanation: 'บอทโต้กลางด้วย ♟ ตรง e5',
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: leanJson }] } }] }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: leanJson }] } }] }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const routineMove: AnalysisRequestExtended = {
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      afterBotFen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      moveHistorySan: ['e4', 'e5'],
      lastMoveSan: 'e4',
      lastMoveUci: 'e2e4',
      playerColor: 'w',
      evalBefore: 15,
      evalAfter: 25,
      stockfishBestMove: 'e4',
      stockfishBestLine: ['e4', 'e5'],
      coachLevel: 'intermediate',
      coachLanguage: 'th',
      coachProvider: 'gemini',
      coachModel: 'gemini-hydrogen',
      coachEffort: 'medium',
      context: 'opening',
      openingName: 'King Pawn',
      botReplySan: 'e5',
      botReplyUci: 'e7e5',
      analysisMode: 'fast',
    };

    const routineResult = await analyzeMoveWithGemini(routineMove, 'AIza-key');
    expect(routineResult.shortSummary).toBe('เปิดเกมดี คุมกลางกระดานด้วย ♙ (เบี้ย)');
    expect(routineResult.coachAdvice).toBe('ลองดูว่า ♘ (ม้า) ตัวไหนควรออกต่อ');

    const [routineUrl, routineInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(routineUrl).toContain('/models/gemini-3.5-flash-lite:generateContent');
    const routineCfg = JSON.parse(String(routineInit.body)).generationConfig;
    expect(routineCfg.thinkingConfig).toEqual({
      thinkingLevel: 'MINIMAL',
      includeThoughts: false,
    });
    expect(routineCfg.responseJsonSchema.properties).not.toHaveProperty('fullExplanation');

    // Critical move: big eval swing (>= 120 cp) escalates to user's selected gemini-hydrogen model.
    await analyzeMoveWithGemini(
      {
        ...routineMove,
        evalBefore: 20,
        evalAfter: -180,
      },
      'AIza-key',
    );

    const [criticalUrl, criticalInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(criticalUrl).toContain('/models/gemini-4-hydrogen:generateContent');
    const criticalCfg = JSON.parse(String(criticalInit.body)).generationConfig;
    expect(criticalCfg.thinkingConfig).toEqual({
      thinkingLevel: 'MEDIUM',
      includeThoughts: false,
    });
  });

  it('streams Gemini SSE chunks incrementally while skipping thought frames', async () => {
    const encoder = new TextEncoder();
    const sseChunks = [
      'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'thinking', thought: true }] } }] }) + '\n\n',
      'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"quality":"good","shortSummary":"คุณดัน ♙ ' }] } }] }) + '\n\n',
      'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'คุมกลาง","warning":null,"coachAdvice":"ดู ♞ ของบอท","focusSquares":["e4"],"tags":["center"],"botReplySan":"e5","botReplyExplanation":"บอทตอบโต้ด้วย ♟"}' }] } }] }) + '\n\n',
    ];

    const moveStream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of sseChunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    });

    const followUpStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ลับคม ' }] } }] }) + '\n\n'));
        controller.enqueue(encoder.encode('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: '♘ ตรง f3' }] } }] }) + '\n\n'));
        controller.close();
      },
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(moveStream, { status: 200 }))
      .mockResolvedValueOnce(new Response(followUpStream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const moveEvents = [];
    for await (const ev of streamMoveAnalysisWithGemini(
      {
        fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
        afterBotFen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
        moveHistorySan: ['e4', 'e5'],
        lastMoveSan: 'e4',
        lastMoveUci: 'e2e4',
        playerColor: 'w',
        evalBefore: 10,
        evalAfter: 20,
        stockfishBestMove: 'e4',
        stockfishBestLine: ['e4', 'e5'],
        coachLevel: 'intermediate',
        coachLanguage: 'th',
        coachProvider: 'gemini',
        coachModel: 'gemini-hydrogen',
        coachEffort: 'low',
        context: 'opening',
        openingName: null,
        botReplySan: 'e5',
        botReplyUci: 'e7e5',
        analysisMode: 'fast',
      },
      'AIza-stream',
    )) {
      moveEvents.push(ev);
    }

    expect(fetchMock.mock.calls[0][0]).toContain('gemini-3.5-flash-lite:streamGenerateContent?alt=sse');
    expect(moveEvents.some((e) => e.type === 'delta')).toBe(true);
    const doneMove = moveEvents.at(-1);
    expect(doneMove?.type).toBe('done');
    if (doneMove?.type === 'done') {
      expect(doneMove.routedTier).toBe('fast');
      expect(doneMove.result.shortSummary).toBe('คุณดัน ♙ (เบี้ย) คุมกลาง');
      expect(doneMove.result.coachAdvice).toBe('ดู ♞ (ม้า) ของบอท');
    }

    const followUpEvents = [];
    for await (const ev of streamFollowUpWithGemini({
      apiKey: 'AIza-stream',
      question: 'ทำไงต่อดี',
      context: { fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', moveHistory: ['e4', 'e5'], language: 'th' },
      model: 'gemini-flash',
      effort: 'low',
    })) {
      followUpEvents.push(ev);
    }

    expect(fetchMock.mock.calls[1][0]).toContain('gemini-3.8-flash:streamGenerateContent?alt=sse');
    const doneFollow = followUpEvents.at(-1);
    expect(doneFollow).toEqual({
      type: 'done',
      result: 'ลับคม ♘ (ม้า) ตรง f3',
    });
  });

  it('refines critical escalation threshold and routes non-high follow-ups to Flash LOW', () => {
    const baseReq: AnalysisRequestExtended = {
      fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
      afterBotFen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      moveHistorySan: ['e4', 'e5', 'Nf3', 'Nc6'],
      lastMoveSan: 'Nf3',
      lastMoveUci: 'g1f3',
      playerColor: 'w',
      evalBefore: 20,
      evalAfter: 120,
      stockfishBestMove: 'Nf3',
      stockfishBestLine: ['Nf3', 'Nc6'],
      coachLevel: 'intermediate',
      coachLanguage: 'th',
      coachProvider: 'gemini',
      coachModel: 'gemini-hydrogen',
      coachEffort: 'medium',
      context: 'opening',
      openingName: 'King Pawn',
    };

    // A +100cp swing or routine check (+) should stay on fast tier; >=150cp swing escalates.
    expect(isCriticalMoveForRouting({ ...baseReq, lastMoveSan: 'Bb5+' })).toBe(false);
    expect(isCriticalMoveForRouting({ ...baseReq, evalBefore: 0, evalAfter: -160 })).toBe(true);

    expect(resolveFollowUpGeminiRoute('gemini-hydrogen', 'low')).toEqual({
      model: 'gemini-flash',
      thinkingLevel: 'LOW',
    });
    expect(resolveFollowUpGeminiRoute('gemini-hydrogen', 'medium')).toEqual({
      model: 'gemini-flash',
      thinkingLevel: 'LOW',
    });
    expect(resolveFollowUpGeminiRoute('gemini-hydrogen', 'high')).toEqual({
      model: 'gemini-hydrogen',
      thinkingLevel: 'HIGH',
    });
    expect(resolveFollowUpGeminiRoute('gemini-flash', 'low')).toEqual({
      model: 'gemini-flash',
      thinkingLevel: 'LOW',
    });
  });
});

