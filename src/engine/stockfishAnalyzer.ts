import { Chess } from 'chess.js';

import type { CandidateMove } from '@/types/chess';

import { normalizeBestMove, StockfishWorkerClient } from './stockfishWorkerClient';

export type ParsedUciInfo = {
  depth: number;
  multipv: number;
  evalCp: number;
  pvUci: string[];
  pvSan: string[];
};

export type PositionEvalResult = {
  evalCp: number | null;
  bestMoveSan: string | null;
  bestLineSan: string[] | null;
  candidates: CandidateMove[];
};

export const EMPTY_POSITION_EVAL: PositionEvalResult = {
  evalCp: null,
  bestMoveSan: null,
  bestLineSan: null,
  candidates: [],
};

export type StockfishBotMove = {
  uci: string;
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
};

export function mapStrengthToStockfishConfig(botStrength: number): {
  skillLevel: number;
  depthLimit: number;
  movetimeMs: number;
} {
  const clamped = Math.min(20, Math.max(1, Math.round(botStrength)));
  const skillLevel =
    clamped <= 1 ? 0 : clamped >= 20 ? 20 : Math.min(20, Math.round(clamped * 1.05));
  const depthLimit =
    clamped <= 3 ? 3 : clamped <= 6 ? 5 : clamped <= 10 ? 9 : clamped <= 15 ? 12 : 15;
  const movetimeMs = Math.min(700, 140 + clamped * 28);

  return { skillLevel, depthLimit, movetimeMs };
}

const UCI_MOVE_TOKEN = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/;
const DEFAULT_MOVETIME_MS = 160;
const DEFAULT_TIMEOUT_MS = 600;
const ENGINE_INIT_TIMEOUT_MS = 6000;
const READY_SYNC_TIMEOUT_MS = 1000;
const SEARCH_DRAIN_TIMEOUT_MS = 250;

function isValidPlayableFen(fen: string): boolean {
  try {
    const chess = new Chess(fen);
    return !chess.isGameOver();
  } catch {
    return false;
  }
}

export function normalizeUciScoreToWhiteCp(
  scoreType: 'cp' | 'mate',
  rawValue: number,
  turn: 'w' | 'b',
): number {
  if (scoreType === 'cp') {
    const whiteCp = turn === 'b' ? -rawValue : rawValue;
    return Math.max(-9900, Math.min(9900, whiteCp));
  }

  if (rawValue === 0) {
    return turn === 'w' ? -10000 : 10000;
  }

  const magnitude = Math.max(1000, 10000 - Math.abs(rawValue) * 10);
  const sideToMoveSign = rawValue > 0 ? 1 : -1;
  const whitePovSign = turn === 'w' ? sideToMoveSign : -sideToMoveSign;
  return whitePovSign * magnitude;
}

export function convertUciLineToSan(
  fen: string,
  uciMoves: string[],
  maxPlies = 6,
): string[] {
  if (!uciMoves.length) {
    return [];
  }

  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return [];
  }

  const sans: string[] = [];
  for (const uci of uciMoves.slice(0, maxPlies)) {
    const match = UCI_MOVE_TOKEN.exec(uci.trim());
    if (!match) {
      break;
    }

    try {
      const move = chess.move({
        from: match[1],
        to: match[2],
        ...(match[3] ? { promotion: match[3] } : {}),
      });
      if (!move) {
        break;
      }
      sans.push(move.san);
    } catch {
      break;
    }
  }

  return sans;
}

export function parseUciInfoLine(line: string, fen: string): ParsedUciInfo | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('info ')) {
    return null;
  }

  // Skip aspiration bound lines when present; wait for exact bounds at depth.
  if (/\b(?:upperbound|lowerbound)\b/.test(trimmed)) {
    return null;
  }

  const scoreMatch = trimmed.match(/\bscore\s+(cp|mate)\s+(-?\d+)\b/);
  if (!scoreMatch) {
    return null;
  }

  const pvMatch = trimmed.match(/\bpv\s+(.+)$/);
  if (!pvMatch) {
    return null;
  }

  const pvUci: string[] = [];
  for (const token of pvMatch[1].trim().split(/\s+/)) {
    if (!UCI_MOVE_TOKEN.test(token)) {
      break;
    }
    pvUci.push(token);
  }

  if (pvUci.length === 0) {
    return null;
  }

  const depthMatch = trimmed.match(/\bdepth\s+(\d+)\b/);
  const multipvMatch = trimmed.match(/\bmultipv\s+(\d+)\b/);
  const turn: 'w' | 'b' = fen.trim().split(/\s+/)[1] === 'b' ? 'b' : 'w';
  const scoreType = scoreMatch[1] as 'cp' | 'mate';
  const rawScore = Number.parseInt(scoreMatch[2], 10);

  if (Number.isNaN(rawScore)) {
    return null;
  }

  const evalCp = normalizeUciScoreToWhiteCp(scoreType, rawScore, turn);
  const pvSan = convertUciLineToSan(fen, pvUci, 6);

  return {
    depth: depthMatch ? Number.parseInt(depthMatch[1], 10) : 0,
    multipv: multipvMatch ? Number.parseInt(multipvMatch[1], 10) : 1,
    evalCp,
    pvUci,
    pvSan,
  };
}

class StockfishBrowserAnalyzer {
  private client: StockfishWorkerClient | null = null;
  private readyPromise: Promise<boolean> | null = null;
  private queue: Promise<void> = Promise.resolve();
  private disabled = false;
  private initFailures = 0;
  private loggedUnavailable = false;

  async evaluate(
    fen: string,
    options: { movetimeMs?: number; timeoutMs?: number } = {},
  ): Promise<PositionEvalResult> {
    if (this.disabled || !StockfishWorkerClient.isSupported()) {
      return EMPTY_POSITION_EVAL;
    }

    const resultPromise = this.queue.then(() => this.runEvaluation(fen, options));
    this.queue = resultPromise.then(
      () => undefined,
      () => undefined,
    );

    return resultPromise;
  }

  async bestMove(
    fen: string,
    botStrength: number,
    maxTimeMs?: number,
  ): Promise<StockfishBotMove | null> {
    if (this.disabled || !StockfishWorkerClient.isSupported()) {
      return null;
    }

    const movePromise = this.queue.then(() => this.runBotSearch(fen, botStrength, maxTimeMs));
    this.queue = movePromise.then(
      () => undefined,
      () => undefined,
    );

    return movePromise;
  }

  dispose(): void {
    this.client?.stop();
    this.client = null;
    this.readyPromise = null;
  }

  private markFailure(reason: string, fatal = false): void {
    this.initFailures += 1;
    if (
      fatal ||
      this.initFailures >= 2 ||
      /SharedArrayBuffer|WebAssembly|crossOriginIsolated/i.test(reason)
    ) {
      this.disabled = true;
    }
    if (!this.loggedUnavailable) {
      this.loggedUnavailable = true;
      console.warn('[stockfish]', reason);
    }
  }

  private async ensureReady(): Promise<boolean> {
    if (this.disabled || !StockfishWorkerClient.isSupported()) {
      return false;
    }

    if (this.readyPromise) {
      return this.readyPromise;
    }

    this.readyPromise = new Promise<boolean>((resolve) => {
      const client = new StockfishWorkerClient();
      this.client = client;

      let settled = false;
      let sawUciOk = false;

      const finish = (ok: boolean) => {
        if (settled) {
          return;
        }
        settled = true;
        window.clearTimeout(timer);
        unsubscribe();
        if (ok) {
          this.initFailures = 0;
        } else {
          this.dispose();
        }
        resolve(ok);
      };

      const timer = window.setTimeout(() => {
        this.markFailure('initialization timeout');
        finish(false);
      }, ENGINE_INIT_TIMEOUT_MS);

      const unsubscribe = client.subscribe((line) => {
        if (line.startsWith('error engine unavailable:')) {
          const reason = line.slice('error engine unavailable:'.length).trim() || 'engine unavailable';
          this.markFailure(reason);
          finish(false);
          return;
        }

        const trimmed = line.trim();
        if (!sawUciOk && trimmed === 'uciok') {
          sawUciOk = true;
          client.send('setoption name MultiPV value 2');
          client.send('isready');
          return;
        }

        if (sawUciOk && trimmed === 'readyok') {
          finish(true);
        }
      });

      if (!client.start() || !client.send('uci')) {
        this.markFailure('failed to start worker or send uci');
        finish(false);
      }
    });

    return this.readyPromise;
  }

  private waitForReady(
    client: StockfishWorkerClient,
    timeoutMs = READY_SYNC_TIMEOUT_MS,
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      let settled = false;

      const finish = (ok: boolean) => {
        if (settled) {
          return;
        }
        settled = true;
        window.clearTimeout(timer);
        unsubscribe();
        resolve(ok);
      };

      const timer = window.setTimeout(() => finish(false), timeoutMs);

      const unsubscribe = client.subscribe((line) => {
        if (line.startsWith('error engine unavailable:')) {
          const reason = line.slice('error engine unavailable:'.length).trim() || 'engine unavailable';
          this.markFailure(reason);
          finish(false);
          return;
        }

        if (line.trim() === 'readyok') {
          finish(true);
        }
      });

      if (!client.send('isready')) {
        finish(false);
      }
    });
  }

  private async runEvaluation(
    fen: string,
    options: { movetimeMs?: number; timeoutMs?: number },
  ): Promise<PositionEvalResult> {
    if (!isValidPlayableFen(fen)) {
      return EMPTY_POSITION_EVAL;
    }

    const ready = await this.ensureReady();
    if (!ready || !this.client) {
      return EMPTY_POSITION_EVAL;
    }

    const client = this.client;
    client.send('setoption name UCI_LimitStrength value false');
    client.send('setoption name Skill Level value 20');
    client.send('setoption name MultiPV value 2');

    const synced = await this.waitForReady(client, READY_SYNC_TIMEOUT_MS);
    if (!synced) {
      this.dispose();
      return EMPTY_POSITION_EVAL;
    }

    const movetimeMs = options.movetimeMs ?? DEFAULT_MOVETIME_MS;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    return new Promise<PositionEvalResult>((resolve) => {
      const byMultiPv = new Map<number, ParsedUciInfo>();
      let bestMoveUci: string | null = null;
      let settled = false;
      let stopping = false;
      let drainTimer: number | null = null;

      const buildResult = (): PositionEvalResult => {
        const sorted = Array.from(byMultiPv.values()).sort((a, b) => a.multipv - b.multipv);
        const primary = sorted[0];

        if (!primary) {
          const fallbackSan = bestMoveUci ? convertUciLineToSan(fen, [bestMoveUci], 1)[0] ?? null : null;
          return {
            evalCp: null,
            bestMoveSan: fallbackSan,
            bestLineSan: fallbackSan ? [fallbackSan] : null,
            candidates: [],
          };
        }

        const candidates: CandidateMove[] = sorted
          .map((entry) => {
            const uci = entry.pvUci[0];
            const san = entry.pvSan[0];
            if (!uci || !san) {
              return null;
            }
            return {
              uci,
              san,
              eval: entry.evalCp,
            };
          })
          .filter((item): item is CandidateMove => item !== null)
          .slice(0, 3);

        const bestSan =
          primary.pvSan[0] ??
          (bestMoveUci ? convertUciLineToSan(fen, [bestMoveUci], 1)[0] ?? null : null);

        return {
          evalCp: primary.evalCp,
          bestMoveSan: bestSan,
          bestLineSan: primary.pvSan.length > 0 ? primary.pvSan : bestSan ? [bestSan] : null,
          candidates,
        };
      };

      const finish = (disposeEngine = false) => {
        if (settled) {
          return;
        }
        settled = true;
        window.clearTimeout(timer);
        if (drainTimer !== null) {
          window.clearTimeout(drainTimer);
          drainTimer = null;
        }
        unsubscribe();
        if (disposeEngine) {
          this.dispose();
        }
        resolve(buildResult());
      };

      const timer = window.setTimeout(() => {
        if (settled || stopping) {
          return;
        }
        stopping = true;
        client.send('stop');
        drainTimer = window.setTimeout(() => {
          finish(true);
        }, SEARCH_DRAIN_TIMEOUT_MS);
      }, timeoutMs);

      const unsubscribe = client.subscribe((line) => {
        if (line.startsWith('error engine unavailable:')) {
          const reason = line.slice('error engine unavailable:'.length).trim() || 'engine unavailable';
          this.markFailure(reason);
          finish(true);
          return;
        }

        const parsed = parseUciInfoLine(line, fen);
        if (parsed) {
          const existing = byMultiPv.get(parsed.multipv);
          if (!existing || parsed.depth >= existing.depth) {
            byMultiPv.set(parsed.multipv, parsed);
          }
          return;
        }

        const bestMove = normalizeBestMove(line);
        if (bestMove) {
          bestMoveUci = bestMove;
          finish(false);
        }
      });

      if (!client.send(`position fen ${fen}`) || !client.send(`go movetime ${movetimeMs}`)) {
        finish(true);
      }
    });
  }

  private async runBotSearch(
    fen: string,
    botStrength: number,
    maxTimeMs?: number,
  ): Promise<StockfishBotMove | null> {
    if (!isValidPlayableFen(fen)) {
      return null;
    }

    const ready = await this.ensureReady();
    if (!ready || !this.client) {
      return null;
    }

    const client = this.client;
    const config = mapStrengthToStockfishConfig(botStrength);
    client.send('setoption name MultiPV value 1');
    client.send('setoption name UCI_LimitStrength value false');
    client.send(`setoption name Skill Level value ${config.skillLevel}`);

    const synced = await this.waitForReady(client, READY_SYNC_TIMEOUT_MS);
    if (!synced) {
      this.dispose();
      return null;
    }

    const budgetMs = Math.max(
      90,
      Math.min(maxTimeMs ?? config.movetimeMs, config.movetimeMs),
    );
    const timeoutMs = budgetMs + 450;

    return new Promise<StockfishBotMove | null>((resolve) => {
      let bestMoveUci: string | null = null;
      let fallbackPvUci: string | null = null;
      let settled = false;
      let stopping = false;
      let drainTimer: number | null = null;

      const parseUciMove = (uci: string | null): StockfishBotMove | null => {
        if (!uci || !UCI_MOVE_TOKEN.test(uci)) {
          return null;
        }
        const promotion = uci[4] as StockfishBotMove['promotion'] | undefined;
        return {
          uci,
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          ...(promotion ? { promotion } : {}),
        };
      };

      const finish = (disposeEngine = false) => {
        if (settled) {
          return;
        }
        settled = true;
        window.clearTimeout(timer);
        if (drainTimer !== null) {
          window.clearTimeout(drainTimer);
          drainTimer = null;
        }
        unsubscribe();
        if (disposeEngine) {
          this.dispose();
        }
        resolve(parseUciMove(bestMoveUci ?? fallbackPvUci));
      };

      const timer = window.setTimeout(() => {
        if (settled || stopping) {
          return;
        }
        stopping = true;
        client.send('stop');
        drainTimer = window.setTimeout(() => {
          finish(true);
        }, SEARCH_DRAIN_TIMEOUT_MS);
      }, timeoutMs);

      const unsubscribe = client.subscribe((line) => {
        if (line.startsWith('error engine unavailable:')) {
          const reason = line.slice('error engine unavailable:'.length).trim() || 'engine unavailable';
          this.markFailure(reason);
          finish(true);
          return;
        }

        const parsed = parseUciInfoLine(line, fen);
        if (parsed && parsed.pvUci[0]) {
          fallbackPvUci = parsed.pvUci[0];
          return;
        }

        const bestMove = normalizeBestMove(line);
        if (bestMove) {
          bestMoveUci = bestMove;
          finish(false);
        }
      });

      if (
        !client.send(`position fen ${fen}`) ||
        !client.send(`go depth ${config.depthLimit} movetime ${budgetMs}`)
      ) {
        finish(true);
      }
    });
  }
}

const singletonAnalyzer = new StockfishBrowserAnalyzer();

export function evaluatePosition(
  fen: string,
  options?: { movetimeMs?: number; timeoutMs?: number },
): Promise<PositionEvalResult> {
  return singletonAnalyzer.evaluate(fen, options);
}

export function getBotBestMove(
  fen: string,
  botStrength: number,
  maxTimeMs?: number,
): Promise<StockfishBotMove | null> {
  return singletonAnalyzer.bestMove(fen, botStrength, maxTimeMs);
}

export function disposeStockfishAnalyzer(): void {
  singletonAnalyzer.dispose();
}
