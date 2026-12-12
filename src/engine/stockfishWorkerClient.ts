export type StockfishLineListener = (line: string) => void;

export type StockfishWorkerClientOptions = {
  workerUrl?: string;
};

type StockfishEngineInstance = {
  addMessageListener: (listener: StockfishLineListener) => void;
  removeMessageListener?: (listener: StockfishLineListener) => void;
  postMessage: (command: string) => void;
  terminate: () => void;
};

type StockfishFactory = (options?: {
  mainScriptUrlOrBlob?: string;
  locateFile?: (path: string) => string;
}) => Promise<StockfishEngineInstance> | StockfishEngineInstance;

const STOCKFISH_BASE_PATH = '/workers/stockfish/';
const UCI_MOVE_PATTERN = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

let stockfishFactoryPromise: Promise<StockfishFactory> | null = null;

function getWindowStockfishFactory(): StockfishFactory | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  return (window as Window & { Stockfish?: StockfishFactory }).Stockfish;
}

function loadStockfishFactory(): Promise<StockfishFactory> {
  const existing = getWindowStockfishFactory();
  if (typeof existing === 'function') {
    return Promise.resolve(existing);
  }

  if (stockfishFactoryPromise) {
    return stockfishFactoryPromise;
  }

  if (typeof document === 'undefined') {
    return Promise.reject(new Error('Document is unavailable to load Stockfish'));
  }

  stockfishFactoryPromise = new Promise<StockfishFactory>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `${STOCKFISH_BASE_PATH}stockfish.js`;
    script.async = true;

    const cleanup = () => {
      script.onload = null;
      script.onerror = null;
    };

    script.onload = () => {
      cleanup();
      const loaded = getWindowStockfishFactory();
      if (typeof loaded === 'function') {
        resolve(loaded);
      } else {
        stockfishFactoryPromise = null;
        script.remove();
        reject(new Error('Stockfish factory global was not initialized'));
      }
    };

    script.onerror = () => {
      cleanup();
      stockfishFactoryPromise = null;
      script.remove();
      reject(new Error('Failed to load /workers/stockfish/stockfish.js'));
    };

    (document.head ?? document.body ?? document.documentElement).appendChild(script);
  });

  return stockfishFactoryPromise;
}

export function normalizeBestMove(line: string): string | null {
  const parts = line.trim().split(/\s+/);

  if (parts[0] !== 'bestmove') {
    return null;
  }

  const move = parts[1];
  if (!move || !UCI_MOVE_PATTERN.test(move)) {
    return null;
  }

  return move;
}

export class StockfishWorkerClient {
  private readonly listeners = new Set<StockfishLineListener>();
  private readonly workerUrl: string | null;
  private readonly useDirectWasm: boolean;
  private worker: Worker | null = null;
  private directEngine: StockfishEngineInstance | null = null;
  private directStarted = false;
  private stopped = false;
  private readonly pendingCommands: string[] = [];

  constructor(options: StockfishWorkerClientOptions = {}) {
    this.workerUrl = options.workerUrl ?? null;
    this.useDirectWasm = !this.workerUrl;
  }

  static isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof Worker !== 'undefined' &&
      typeof WebAssembly === 'object' &&
      typeof SharedArrayBuffer === 'function' &&
      typeof Atomics === 'object' &&
      window.crossOriginIsolated === true
    );
  }

  start(): boolean {
    if (!StockfishWorkerClient.isSupported()) {
      this.notifyEngineUnavailable(
        new Error('SharedArrayBuffer or crossOriginIsolated is unavailable in this context'),
      );
      return false;
    }

    if (this.useDirectWasm) {
      if (this.directEngine || this.directStarted) {
        return true;
      }

      this.stopped = false;
      this.directStarted = true;

      const baseUrl = new URL(STOCKFISH_BASE_PATH, window.location.origin).href;
      const scriptUrl = `${baseUrl}stockfish.js`;

      void loadStockfishFactory()
        .then((factory) =>
          factory({
            mainScriptUrlOrBlob: scriptUrl,
            locateFile: (path) => `${baseUrl}${path}`,
          }),
        )
        .then((engine) => {
          if (this.stopped) {
            engine.terminate();
            return;
          }

          this.directEngine = engine;
          engine.addMessageListener(this.handleDirectLine);

          const queued = this.pendingCommands.splice(0, this.pendingCommands.length);
          for (const cmd of queued) {
            engine.postMessage(cmd);
          }
        })
        .catch((error) => {
          if (!this.stopped) {
            this.notifyEngineUnavailable(error);
            this.stop();
          }
        });

      return true;
    }

    if (this.worker) {
      return true;
    }

    let worker: Worker;
    try {
      worker = new Worker(this.workerUrl!);
    } catch (error) {
      this.notifyEngineUnavailable(error);
      return false;
    }

    worker.addEventListener('message', this.handleWorkerMessage);
    worker.addEventListener('error', this.handleWorkerError);
    worker.addEventListener('messageerror', this.handleWorkerError);
    this.worker = worker;
    return true;
  }

  send(command: string): boolean {
    if (this.useDirectWasm) {
      if (!this.directEngine && !this.directStarted && !this.start()) {
        return false;
      }

      if (!this.directEngine) {
        this.pendingCommands.push(command);
        return true;
      }

      try {
        this.directEngine.postMessage(command);
      } catch (error) {
        this.notifyEngineUnavailable(error);
        this.stop();
        return false;
      }

      return true;
    }

    if (!this.worker && !this.start()) {
      return false;
    }

    try {
      this.worker?.postMessage({ type: 'command', command });
    } catch (error) {
      this.notifyEngineUnavailable(error);
      this.stop();
      return false;
    }

    return true;
  }

  subscribe(listener: StockfishLineListener): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  stop(): void {
    if (this.useDirectWasm) {
      this.stopped = true;
      this.directStarted = false;
      this.pendingCommands.length = 0;

      if (this.directEngine) {
        this.directEngine.removeMessageListener?.(this.handleDirectLine);
        this.directEngine.terminate();
        this.directEngine = null;
      }
      return;
    }

    if (!this.worker) {
      return;
    }

    this.worker.removeEventListener('message', this.handleWorkerMessage);
    this.worker.removeEventListener('error', this.handleWorkerError);
    this.worker.removeEventListener('messageerror', this.handleWorkerError);
    this.worker.terminate();
    this.worker = null;
  }

  private readonly handleDirectLine = (line: string) => {
    const text = typeof line === 'string' ? line : String(line);
    for (const listener of this.listeners) {
      listener(text);
    }
  };

  private readonly handleWorkerMessage = (event: MessageEvent<unknown>) => {
    if (typeof event.data !== 'string') {
      return;
    }

    for (const listener of this.listeners) {
      listener(event.data);
    }
  };

  private readonly handleWorkerError = (event: Event) => {
    this.notifyEngineUnavailable(event);
    this.stop();
  };

  private notifyEngineUnavailable(error: unknown): void {
    const message = this.formatEngineError(error);

    for (const listener of this.listeners) {
      listener(`error engine unavailable: ${message}`);
    }
  }

  private formatEngineError(error: unknown): string {
    if (error instanceof Error && error.message) {
      return error.message;
    }

    if (
      typeof error === 'object' &&
      error !== null &&
      'message' in error &&
      typeof error.message === 'string' &&
      error.message.length > 0
    ) {
      return error.message;
    }

    if (error instanceof Event) {
      return error.type;
    }

    return String(error);
  }
}
