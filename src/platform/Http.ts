import { request as httpRequest } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { connect as tlsConnect } from 'node:tls';
import { logger } from './logger.js';
import { Exit } from './Exit.js';

let _lastRequestId = 0;

type FetchInit = RequestInit & {
  requestId?: number;
  controller?: AbortController;
  proxy?: string;
};

const _httpHeaderEntries = (headers: Record<string, string | string[] | undefined>): [string, string][] =>
  Object.entries(headers).flatMap(([k, v]) => {
    if (Array.isArray(v)) return v.map((s) => [k, s] as [string, string]);
    if (v === undefined) return [];
    return [[k, v] as [string, string]];
  });

const _normalizeHeaders = (headers: HeadersInit | undefined): Record<string, string> => {
  if (headers === undefined) return {};
  if (headers instanceof Headers) return Object.fromEntries(headers.entries());
  if (Array.isArray(headers)) return Object.fromEntries(headers);
  return headers;
};

const MAX_REDIRECTS = 10;
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

const _stripAuthorization = (headers: HeadersInit | undefined): Record<string, string> =>
  Object.fromEntries(Object.entries(_normalizeHeaders(headers)).filter(([k]) => k.toLowerCase() !== 'authorization'));

const _writableBody = (body: BodyInit | null | undefined): string | Uint8Array | undefined =>
  typeof body === 'string' || body instanceof Uint8Array ? body : undefined;

const _httpFetch = (
  url: string,
  proxy: string | undefined,
  init: RequestInit & { signal: AbortSignal },
  hops = 0
): Promise<Response> =>
  new Promise((resolve, reject) => {
    const target = new URL(url);
    const { signal } = init;
    const headers = { Host: target.host, ..._normalizeHeaders(init.headers) };
    const body = _writableBody(init.body);

    const onResponse = (incomingMessage: IncomingMessage): void => {
      const chunks: Buffer[] = [];
      incomingMessage.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      incomingMessage.on('end', () => {
        const statusCode = incomingMessage.statusCode ?? 200;
        const location = incomingMessage.headers['location'];
        if (location !== undefined && hops < MAX_REDIRECTS && statusCode >= 300 && statusCode < 400) {
          const nextUrl = new URL(location, url);
          const nextInit =
            nextUrl.origin === target.origin ? init : { ...init, headers: _stripAuthorization(init.headers) };
          resolve(_httpFetch(nextUrl.href, proxy, nextInit, hops + 1));
          return;
        }
        const responseHeaders = new Headers(_httpHeaderEntries(incomingMessage.headers));
        resolve(
          new Response(NULL_BODY_STATUSES.has(statusCode) ? null : Buffer.concat(chunks), {
            status: statusCode,
            statusText: incomingMessage.statusMessage ?? '',
            headers: responseHeaders
          })
        );
      });
      incomingMessage.on('error', reject);
    };

    const wireRequest = (request: ReturnType<typeof httpRequest>): void => {
      request.on('error', reject);
      if (signal.aborted) {
        request.destroy(new DOMException('The operation was aborted.', 'AbortError'));
        return;
      }
      const onAbort = () => request.destroy(new DOMException('The operation was aborted.', 'AbortError'));
      signal.addEventListener('abort', onAbort, { once: true });
      request.on('close', () => signal.removeEventListener('abort', onAbort));
      request.end(body);
    };

    if (proxy !== undefined && target.protocol === 'https:') {
      const proxyUrl = new URL(proxy);
      const targetPort = Number(target.port || '443');
      const connectRequest = httpRequest({
        hostname: proxyUrl.hostname,
        port: Number(proxyUrl.port || '80'),
        method: 'CONNECT',
        path: `${target.hostname}:${targetPort}`,
        headers: { Host: `${target.hostname}:${targetPort}` }
      });
      connectRequest.on('connect', (response, socket) => {
        if (response.statusCode !== 200) {
          socket.destroy();
          reject(new Error(`Proxy refused CONNECT with status ${response.statusCode}`));
          return;
        }
        wireRequest(
          httpsRequest(
            {
              hostname: target.hostname,
              port: targetPort,
              method: init.method ?? 'GET',
              path: target.pathname + target.search,
              headers,
              createConnection: () => tlsConnect({ socket, servername: target.hostname })
            },
            onResponse
          )
        );
      });
      connectRequest.on('error', reject);
      connectRequest.end();
      return;
    }

    const isProxy = proxy !== undefined;
    const endpoint = isProxy ? new URL(proxy) : target;
    const isEndpointIsHttps = endpoint.protocol === 'https:';
    const requestFunction = isEndpointIsHttps ? httpsRequest : httpRequest;
    wireRequest(
      requestFunction(
        {
          hostname: endpoint.hostname,
          port: Number(endpoint.port || (isEndpointIsHttps ? '443' : '80')),
          method: init.method ?? 'GET',
          path: isProxy ? url : target.pathname + target.search,
          headers
        },
        onResponse
      )
    );
  });

const _fetch = async (url: string, init?: FetchInit): Promise<Response> => {
  const { requestId = ++_lastRequestId, controller = new AbortController(), proxy, ...fetchInit } = init ?? {};
  let abortForwarder: (() => void) | undefined;
  if (init?.signal?.aborted) {
    controller.abort();
  } else if (init?.signal) {
    abortForwarder = () => controller.abort();
    init.signal.addEventListener('abort', abortForwarder);
  }
  const loggedInit = Object.keys(fetchInit).length > 0 ? fetchInit : undefined;
  using _ = Exit.registerAsyncTask({
    name: `http.fetch#${requestId}`,
    stop: () => controller.abort()
  });
  logger.debug({
    source: 'http',
    message: `${fetchInit?.method ?? 'GET'} ${url}`,
    data: { requestId, init: loggedInit }
  });
  try {
    const response = await _httpFetch(url, proxy, { ...fetchInit, signal: controller.signal });
    const headers: Record<string, string | string[]> = Object.fromEntries(response.headers);
    logger.debug({
      source: 'http',
      message: `${response.status} ${response.statusText}`,
      data: { requestId, status: response.status, headers }
    });
    return response;
  } catch (error) {
    logger.debug({ source: 'http', message: 'error caught', data: { requestId }, error });
    throw error;
  } finally {
    if (abortForwarder) {
      init?.signal?.removeEventListener('abort', abortForwarder);
    }
  }
};

export const Http = {
  async fetch(url: string, init?: RequestInit & { proxy?: string }): Promise<Response> {
    return _fetch(url, init);
  },

  async getAsText(url: string): Promise<string> {
    const requestId = ++_lastRequestId;
    const controller = new AbortController();
    const response = await _fetch(url, { method: 'GET', requestId, controller });
    if (!response.ok) {
      throw new Error('HTTP request failed');
    }
    using _ = Exit.registerAsyncTask({
      name: `http.getAsText#${requestId}`,
      stop: () => controller.abort()
    });
    const text = await response.text();
    logger.debug({ source: 'http', message: text, data: { requestId } });
    return text;
  }
};
