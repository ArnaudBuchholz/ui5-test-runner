import { it, expect, vi, beforeAll, afterAll, beforeEach, describe } from 'vitest';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import type { Http as HttpType } from './Http.js';
import { Exit } from './Exit.js';
import { logger } from './logger.js';
import { __lastRegisteredExitAsyncTask, __unregisterExitAsyncTask } from './mock.js';

const { Http } = await vi.importActual<{ Http: typeof HttpType }>('./Http.js');

type Handler = (request: IncomingMessage, response_: ServerResponse) => void;

let server: Server;
let baseUrl: string;
let handler: Handler;
let lastRequest: { method?: string; url?: string; headers: IncomingMessage['headers'] };

beforeAll(
  () =>
    new Promise<void>((resolve) => {
      server = createServer((request, response_) => {
        lastRequest = { method: request.method, url: request.url, headers: request.headers };
        handler(request, response_);
      });
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    })
);

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const RESPONSE_BODY = 'responseText';
const defaultHandler: Handler = (_request, response_) => {
  response_.writeHead(200, 'status200', { 'content-type': 'application/json' });
  response_.end(RESPONSE_BODY);
};

beforeEach(() => {
  vi.clearAllMocks();
  lastRequest = { headers: {} };
  handler = defaultHandler;
});

describe('Http.fetch', () => {
  describe('asynchronous task', () => {
    it('registers itself as an async task', async () => {
      await Http.fetch(`${baseUrl}/test`);
      expect(Exit.registerAsyncTask).toHaveBeenCalledWith({
        name: expect.stringMatching(/^http\.fetch#\d+$/) as string,
        stop: expect.any(Function) as () => void
      });
      expect(__unregisterExitAsyncTask).toHaveBeenCalledOnce();
    });

    it('cancels the request when the exit task is stopped', async () => {
      handler = (_request, _response) => {}; // hang - never respond
      const fetchPromise = Http.fetch(`${baseUrl}/test`);
      await vi.waitFor(() => expect(Exit.registerAsyncTask).toHaveBeenCalled());
      void __lastRegisteredExitAsyncTask.stop();
      await expect(fetchPromise).rejects.toThrow();
    });
  });

  describe('logging', () => {
    it('logs the request with default GET method', async () => {
      await Http.fetch(`${baseUrl}/test`);
      expect(logger.debug).toHaveBeenCalledWith({
        source: 'http',
        message: `GET ${baseUrl}/test`,
        data: { requestId: expect.any(Number) as number, init: undefined }
      });
    });

    it('logs the request with a custom method', async () => {
      await Http.fetch(`${baseUrl}/test`, { method: 'HEAD' });
      expect(logger.debug).toHaveBeenCalledWith({
        source: 'http',
        message: `HEAD ${baseUrl}/test`,
        data: { requestId: expect.any(Number) as number, init: { method: 'HEAD' } }
      });
    });

    it('logs the response status', async () => {
      await Http.fetch(`${baseUrl}/test`);
      expect(logger.debug).toHaveBeenCalledWith({
        source: 'http',
        message: `200 status200`,
        data: {
          requestId: expect.any(Number) as number,
          status: 200,
          headers: expect.objectContaining({ 'content-type': 'application/json' }) as unknown
        }
      });
    });

    it('logs and rethrows network errors', async () => {
      handler = (_request, response_) => {
        response_.destroy();
      };
      await expect(Http.fetch(`${baseUrl}/test`)).rejects.toThrow();
      expect(logger.debug).toHaveBeenCalledWith(expect.objectContaining({ source: 'http', message: 'error caught' }));
    });
  });

  it('cancels the request when an external abort signal fires', async () => {
    handler = (_request, _response) => {}; // hang
    const externalController = new AbortController();
    const fetchPromise = Http.fetch(`${baseUrl}/test`, { signal: externalController.signal });
    await vi.waitFor(() => expect(Exit.registerAsyncTask).toHaveBeenCalled());
    externalController.abort();
    await expect(fetchPromise).rejects.toThrow();
  });

  it('rejects without sending the request when the signal is already aborted', async () => {
    let isServerHit = false;
    handler = (_request, response_) => {
      isServerHit = true;
      response_.writeHead(200);
      response_.end();
    };
    const externalController = new AbortController();
    externalController.abort();
    await expect(Http.fetch(`${baseUrl}/test`, { signal: externalController.signal })).rejects.toThrow();
    expect(isServerHit).toBe(false);
  });

  it('returns the Response object with correct status and body', async () => {
    const result = await Http.fetch(`${baseUrl}/test`);
    expect(result.status).toBe(200);
    expect(await result.text()).toBe(RESPONSE_BODY);
  });

  it('returns the response for a 204 No Content status', async () => {
    handler = (_request, response_) => {
      response_.writeHead(204);
      response_.end();
    };
    const result = await Http.fetch(`${baseUrl}/test`);
    expect(result.status).toBe(204);
  });

  it('sends the request with the provided method and headers', async () => {
    await Http.fetch(`${baseUrl}/test`, { method: 'POST', headers: { 'x-foo': 'bar' } });
    expect(lastRequest.method).toBe('POST');
    expect(lastRequest.headers['x-foo']).toBe('bar');
  });

  it('sends the request body', async () => {
    let received = '';
    handler = (request, response_) => {
      request.on('data', (chunk: Buffer) => {
        received += chunk.toString();
      });
      request.on('end', () => {
        response_.writeHead(200);
        response_.end();
      });
    };
    await Http.fetch(`${baseUrl}/test`, { method: 'POST', body: 'payload' });
    expect(received).toBe('payload');
  });

  describe('proxy', () => {
    it('routes the request through the proxy with the full target URL as path and correct Host header', async () => {
      let receivedPath = '';
      let receivedHost = '';
      const proxyServer = createServer((request, response_) => {
        receivedPath = request.url ?? '';
        receivedHost = request.headers['host'] as string;
        response_.writeHead(200);
        response_.end('proxied');
      });
      await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
      const { port } = proxyServer.address() as AddressInfo;
      try {
        // eslint-disable-next-line sonarjs/no-clear-text-protocols
        const result = await Http.fetch('http://proxy-only:1234/test/page.html', {
          proxy: `http://127.0.0.1:${port}`
        });
        expect(result.status).toBe(200);
        // eslint-disable-next-line sonarjs/no-clear-text-protocols
        expect(receivedPath).toBe('http://proxy-only:1234/test/page.html');
        expect(receivedHost).toBe('proxy-only:1234');
      } finally {
        await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
      }
    });

    it('routes direct requests to the target without proxy involvement', async () => {
      let isProxyHit = false;
      const proxyServer = createServer((_request, response_) => {
        isProxyHit = true;
        response_.writeHead(200);
        response_.end('');
      });
      await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
      try {
        await Http.fetch(`${baseUrl}/test`); // no proxy option
        expect(isProxyHit).toBe(false);
        expect(lastRequest.url).toBe('/test'); // plain path, not full URL
      } finally {
        await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
      }
    });

    it('tunnels an HTTPS target through the proxy using CONNECT', async () => {
      const outcome = Promise.withResolvers<{ via: string; authority?: string }>();
      let tunnelSocket: Duplex | undefined;
      const proxyServer = createServer((request, response_) => {
        outcome.resolve({ via: 'request', authority: request.url });
        response_.writeHead(200);
        response_.end();
      });
      proxyServer.on('connect', (request, socket) => {
        tunnelSocket = socket;
        socket.on('error', () => {}); // ignore the reset once the doomed TLS handshake starts
        outcome.resolve({ via: 'connect', authority: request.url });
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      });
      await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
      const { port } = proxyServer.address() as AddressInfo;
      try {
        void Http.fetch('https://example.com:8443/page.html', { proxy: `http://127.0.0.1:${port}` }).catch(() => {});
        expect(await outcome.promise).toStrictEqual({ via: 'connect', authority: 'example.com:8443' });
      } finally {
        tunnelSocket?.destroy();
        await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
      }
    });

    it('rejects when the proxy refuses the CONNECT tunnel', async () => {
      const proxyServer = createServer();
      proxyServer.on('connect', (_request, socket) => {
        socket.on('error', () => {});
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.end();
      });
      await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
      const { port } = proxyServer.address() as AddressInfo;
      try {
        await expect(
          Http.fetch('https://example.com:8443/page.html', { proxy: `http://127.0.0.1:${port}` })
        ).rejects.toThrow();
      } finally {
        await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
      }
    });
  });

  describe('redirects', () => {
    it('follows a 301 redirect to its Location', async () => {
      let redirectServer: ReturnType<typeof createServer> | undefined;
      await new Promise<void>((resolve) => {
        redirectServer = createServer((request, response_) => {
          response_.writeHead(200, { 'content-type': 'text/plain' });
          response_.end('final');
        });
        redirectServer.listen(0, '127.0.0.1', resolve);
      });
      const { port: finalPort } = (redirectServer as ReturnType<typeof createServer>).address() as AddressInfo;
      handler = (_request, response_) => {
        response_.writeHead(301, { location: `http://127.0.0.1:${finalPort}/final` });
        response_.end();
      };
      try {
        const result = await Http.fetch(`${baseUrl}/redirect`);
        expect(result.status).toBe(200);
        expect(await result.text()).toBe('final');
      } finally {
        await new Promise<void>((resolve) =>
          (redirectServer as ReturnType<typeof createServer>).close(() => resolve())
        );
      }
    });

    it('follows a redirect with a relative Location', async () => {
      handler = (request, response_) => {
        if (request.url === '/final') {
          response_.writeHead(200, { 'content-type': 'text/plain' });
          response_.end('final');
        } else {
          response_.writeHead(301, { location: '/final' });
          response_.end();
        }
      };
      const result = await Http.fetch(`${baseUrl}/redirect`);
      expect(result.status).toBe(200);
      expect(await result.text()).toBe('final');
    });

    it('strips the Authorization header when a redirect crosses origin', async () => {
      let targetServer: ReturnType<typeof createServer> | undefined;
      let receivedAuth: string | undefined = 'sentinel';
      await new Promise<void>((resolve) => {
        targetServer = createServer((request, response_) => {
          receivedAuth = request.headers['authorization'];
          response_.writeHead(200);
          response_.end('final');
        });
        targetServer.listen(0, '127.0.0.1', resolve);
      });
      const { port } = (targetServer as ReturnType<typeof createServer>).address() as AddressInfo;
      handler = (_request, response_) => {
        response_.writeHead(301, { location: `http://127.0.0.1:${port}/final` });
        response_.end();
      };
      try {
        await Http.fetch(`${baseUrl}/redirect`, { headers: { Authorization: 'Basic abc' } });
        expect(receivedAuth).toBeUndefined();
      } finally {
        await new Promise<void>((resolve) => (targetServer as ReturnType<typeof createServer>).close(() => resolve()));
      }
    });

    it('keeps the Authorization header on a same-origin redirect', async () => {
      let receivedAuth: string | undefined;
      handler = (request, response_) => {
        if (request.url === '/final') {
          receivedAuth = request.headers['authorization'];
          response_.writeHead(200);
          response_.end('final');
        } else {
          response_.writeHead(301, { location: '/final' });
          response_.end();
        }
      };
      await Http.fetch(`${baseUrl}/redirect`, { headers: { Authorization: 'Basic abc' } });
      expect(receivedAuth).toBe('Basic abc');
    });
  });
});

describe('Http.getAsText', () => {
  it('sends a GET request', async () => {
    await Http.getAsText(`${baseUrl}/test`);
    expect(lastRequest.method).toBe('GET');
  });

  it('returns the response body as text', async () => {
    const text = await Http.getAsText(`${baseUrl}/test`);
    expect(text).toBe(RESPONSE_BODY);
  });

  it('logs the response body text', async () => {
    await Http.getAsText(`${baseUrl}/test`);
    expect(logger.debug).toHaveBeenCalledWith({
      source: 'http',
      message: RESPONSE_BODY,
      data: { requestId: expect.any(Number) as number }
    });
  });

  it('registers itself as an async task while getting the text if response is ok', async () => {
    await Http.getAsText(`${baseUrl}/test`);
    expect(Exit.registerAsyncTask).toHaveBeenCalledWith({
      name: expect.stringMatching(/^http\.getAsText#\d+$/) as string,
      stop: expect.any(Function) as () => void
    });
    expect(__unregisterExitAsyncTask).toHaveBeenCalledTimes(2); // +1 for the _fetch
  });

  it('throws on non-ok response', async () => {
    handler = (_request, response_) => {
      response_.writeHead(500);
      response_.end();
    };
    await expect(Http.getAsText(`${baseUrl}/test`)).rejects.toThrow('HTTP request failed');
  });

  it('does not register itself as an async task on non-ok response', async () => {
    handler = (_request, response_) => {
      response_.writeHead(500);
      response_.end();
    };
    await expect(Http.getAsText(`${baseUrl}/test`)).rejects.toThrow();
    expect(Exit.registerAsyncTask).not.toHaveBeenCalledWith({
      name: expect.stringMatching(/^http\.getAsText#\d+$/) as string,
      stop: expect.any(Function) as () => void
    });
  });

  it('logs the body text on the same requestId as the request', async () => {
    await Http.getAsText(`${baseUrl}/test`);
    const logDebugCalls = vi.mocked(logger.debug).mock.calls;
    const requestLog = logDebugCalls[0];
    expect.assert(requestLog !== undefined);
    expect.assert(requestLog[0].source === 'http');
    expect(requestLog[0].message).toContain(baseUrl);
    const textLog = logDebugCalls[2]; // 1 is response log
    expect.assert(textLog !== undefined);
    expect.assert(textLog[0].source === 'http');
    expect(textLog[0].message).toStrictEqual(RESPONSE_BODY);
    expect(requestLog[0].data.requestId).toStrictEqual(textLog[0].data.requestId);
  });
});
