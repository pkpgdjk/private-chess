export async function apiJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...init,
    headers,
  });

  if (!response.ok) {
    throw new Error(await extractErrorMessage(response));
  }

  return response.json() as Promise<T>;
}

export async function apiSse<TDelta, TDone>(
  path: string,
  init: RequestInit,
  handlers: {
    onDelta?: (event: TDelta) => void;
    signal?: AbortSignal;
  } = {},
): Promise<TDone> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'text/event-stream');

  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...init,
    headers,
    signal: handlers.signal ?? init.signal,
  });

  if (!response.ok) {
    throw new Error(await extractErrorMessage(response));
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return response.json() as Promise<TDone>;
  }

  if (!response.body) {
    throw new Error('Streaming response body unavailable');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let eventName = 'message';
  let dataLines: string[] = [];
  let donePayload: TDone | undefined;

  const dispatchEvent = () => {
    if (dataLines.length === 0) {
      eventName = 'message';
      return;
    }

    const raw = dataLines.join('\n').trim();
    const currentEvent = eventName;
    eventName = 'message';
    dataLines = [];

    if (!raw) {
      return;
    }

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (currentEvent === 'error' || parsed.type === 'error') {
      const errorMsg = typeof parsed.error === 'string' ? parsed.error : 'AI coach request failed';
      throw new Error(errorMsg);
    }
    if (currentEvent === 'delta' || parsed.type === 'delta') {
      handlers.onDelta?.(parsed as unknown as TDelta);
      return;
    }
    if (currentEvent === 'done' || parsed.type === 'done') {
      donePayload = parsed as unknown as TDone;
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);

        if (line === '') {
          dispatchEvent();
        } else if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }

        newlineIndex = buffer.indexOf('\n');
      }
    }

    buffer += decoder.decode().replace(/\r\n/g, '\n');
    if (buffer.startsWith('event:')) {
      eventName = buffer.slice(6).trim();
    } else if (buffer.startsWith('data:')) {
      dataLines.push(buffer.slice(5).trimStart());
    }
    dispatchEvent();
  } finally {
    reader.releaseLock();
  }

  if (donePayload === undefined) {
    throw new Error('AI coach stream ended before completing');
  }

  return donePayload;
}

async function extractErrorMessage(response: Response): Promise<string> {
  let message = `Request failed with status ${response.status}`;

  try {
    const body: unknown = await response.json();

    if (
      body &&
      typeof body === 'object' &&
      'error' in body &&
      typeof body.error === 'string'
    ) {
      message = body.error;
    }
  } catch {
    // Preserve the status-based message when the response is not JSON.
  }

  return message;
}
