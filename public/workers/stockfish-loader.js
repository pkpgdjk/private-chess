/* global Stockfish */

const STOCKFISH_BASE_PATH = '/workers/stockfish/';

let enginePromise = null;

function resolveAssetUrl(path) {
  return new URL(`${STOCKFISH_BASE_PATH}${path}`, self.location.origin).href;
}

function postEngineLine(line) {
  self.postMessage(String(line));
}

function postEngineError(error) {
  self.postMessage(`error engine unavailable: ${error instanceof Error ? error.message : String(error)}`);
}

function getEngine() {
  if (!enginePromise) {
    if (typeof SharedArrayBuffer !== 'function' || typeof WebAssembly !== 'object') {
      const unsupportedError = new Error(
        'SharedArrayBuffer or WebAssembly is unavailable in this context',
      );
      postEngineError(unsupportedError);
      enginePromise = Promise.reject(unsupportedError);
      return enginePromise;
    }

    try {
      const mainScriptUrl = resolveAssetUrl('stockfish.js');
      self.importScripts(mainScriptUrl);

      enginePromise = Promise.resolve(
        Stockfish({
          mainScriptUrlOrBlob: mainScriptUrl,
          locateFile(path) {
            return resolveAssetUrl(path);
          },
        }),
      ).then(
        (engine) => {
          engine.addMessageListener(postEngineLine);

          return engine;
        },
        (error) => {
          postEngineError(error);
          throw error;
        },
      );
    } catch (error) {
      postEngineError(error);
      enginePromise = Promise.reject(error);
    }
  }

  return enginePromise;
}

function sendCommand(command) {
  getEngine()
    .then((engine) => {
      try {
        engine.postMessage(command);
      } catch (error) {
        postEngineError(error);
      }
    })
    .catch(() => undefined);
}

self.addEventListener('message', (event) => {
  const data = event.data;
  const command = typeof data === 'string' ? data : data?.command;

  if (typeof command !== 'string' || command.length === 0) {
    return;
  }

  sendCommand(command);
});
