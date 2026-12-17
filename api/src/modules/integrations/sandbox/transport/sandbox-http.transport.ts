import type { IncomingMessage } from "node:http";
import { request as httpRequest } from "node:http";
import { request as httpsRequest, type RequestOptions as HttpsRequestOptions } from "node:https";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { SandboxProtocolError, SandboxTimeout, SandboxUnreachable } from "../errors/sandbox.errors";

export interface SandboxHttpRequest {
    url: URL;
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    headers: Record<string, string>;
    body?: string;
    connectTimeoutMs: number;
    readTimeoutMs: number;
    maxResponseBytes: number;
    /** Test/dev only. Production configuration never allows http://. */
    allowInsecure?: boolean;
}

export interface SandboxHttpResponse {
    statusCode: number;
    headers: Record<string, string | string[] | undefined>;
    body: string;
}

export type SandboxRequester = (request: SandboxHttpRequest) => Promise<SandboxHttpResponse>;

const REDIRECT_MIN = 300;
const REDIRECT_MAX = 399;

function decompressBody(buffer: Buffer, contentEncoding: string | string[] | undefined, maxBytes: number): Buffer {
    const encoding = (Array.isArray(contentEncoding) ? contentEncoding.join(",") : String(contentEncoding ?? "")).toLowerCase();

    try {
        if (encoding.includes("br")) {
            return brotliDecompressSync(buffer, { maxOutputLength: maxBytes });
        }

        if (encoding.includes("gzip")) {
            return gunzipSync(buffer, { maxOutputLength: maxBytes });
        }

        if (encoding.includes("deflate")) {
            return inflateSync(buffer, { maxOutputLength: maxBytes });
        }
    } catch (error) {
        throw new SandboxProtocolError(`Sandbox response could not be decompressed or exceeded the ${maxBytes}-byte limit`, {
            cause: error,
        });
    }

    return buffer;
}

function classifyRequestError(error: NodeJS.ErrnoException): Error {
    const message = String(error.message ?? "").toLowerCase();

    switch (error.code) {
        case "ECONNREFUSED":
        case "ENOTFOUND":
        case "EAI_AGAIN":
        case "EHOSTUNREACH":
        case "ENETUNREACH":
        case "ECONNRESET":
            return new SandboxUnreachable("Sandbox endpoint is unreachable", { cause: error });
        case "ETIMEDOUT":
        case "ERR_TLS_HANDSHAKE_TIMEOUT":
            return new SandboxTimeout("Connection to Sandbox timed out", { cause: error });
        default:
            break;
    }

    if (message.includes("timed out") || message.includes("timeout")) {
        return new SandboxTimeout("Sandbox request timed out", { cause: error });
    }

    return new SandboxUnreachable("Sandbox request failed", { cause: error });
}

/**
 * Minimal hardened JSON transport: HTTPS only (unless explicitly allowed for
 * tests), no redirect following, connect/read timeouts, and a hard
 * response-size cap. It never logs; the client does that.
 */
export const nodeSandboxRequester: SandboxRequester = request => sendSandboxRequest(request);

function sendSandboxRequest(options: SandboxHttpRequest): Promise<SandboxHttpResponse> {
    const { url } = options;
    const isHttps = url.protocol === "https:";

    if (!isHttps && !(options.allowInsecure && url.protocol === "http:")) {
        return Promise.reject(new SandboxProtocolError(`Refusing to call Sandbox over ${url.protocol}; https:// is required`));
    }

    return new Promise<SandboxHttpResponse>((resolve, reject) => {
        let settled = false;
        let response: IncomingMessage | undefined;
        let connectTimer: NodeJS.Timeout | undefined;

        const cleanupTimers = (): void => {
            if (connectTimer) {
                clearTimeout(connectTimer);
                connectTimer = undefined;
            }
        };

        const fail = (error: Error): void => {
            if (settled) {
                return;
            }

            settled = true;
            cleanupTimers();
            response?.destroy();
            request?.destroy();
            reject(error);
        };

        const succeed = (value: SandboxHttpResponse): void => {
            if (settled) {
                return;
            }

            settled = true;
            cleanupTimers();
            resolve(value);
        };

        const requestOptions: HttpsRequestOptions = {
            protocol: url.protocol,
            hostname: url.hostname,
            port: url.port || (isHttps ? 443 : 80),
            path: `${url.pathname}${url.search}`,
            method: options.method,
            headers: {
                ...options.headers,
                ...(options.body !== undefined ? { "Content-Length": Buffer.byteLength(options.body) } : {}),
            },
        };

        const request = isHttps ? httpsRequest(requestOptions, incoming => handleResponse(incoming)) : httpRequest(requestOptions, incoming => handleResponse(incoming));

        function handleResponse(incoming: IncomingMessage): void {
            response = incoming;

            const statusCode = incoming.statusCode ?? 0;

            if (statusCode >= REDIRECT_MIN && statusCode <= REDIRECT_MAX) {
                incoming.resume();
                fail(new SandboxProtocolError(`Sandbox endpoint returned a redirect (HTTP ${statusCode}); redirects are not followed`, { details: { statusCode } }));

                return;
            }

            const contentType = String(incoming.headers["content-type"] ?? "").toLowerCase();

            if (contentType.includes("text/html")) {
                incoming.resume();
                fail(
                    new SandboxProtocolError("Sandbox endpoint returned HTML instead of JSON", {
                        details: { statusCode, contentType },
                    })
                );

                return;
            }

            const chunks: Buffer[] = [];
            let total = 0;

            incoming.on("data", (chunk: Buffer) => {
                total += chunk.length;

                if (total > options.maxResponseBytes) {
                    fail(new SandboxProtocolError(`Sandbox response exceeded the ${options.maxResponseBytes}-byte limit`, { details: { statusCode } }));

                    return;
                }

                chunks.push(chunk);
            });

            incoming.on("end", () => {
                try {
                    const decoded = decompressBody(Buffer.concat(chunks), incoming.headers["content-encoding"], options.maxResponseBytes);

                    succeed({
                        statusCode,
                        headers: incoming.headers,
                        body: decoded.toString("utf8"),
                    });
                } catch (error) {
                    fail(error instanceof Error ? error : new SandboxProtocolError("Sandbox response could not be read"));
                }
            });

            incoming.on("error", error => {
                fail(new SandboxUnreachable("Sandbox response stream failed", { cause: error }));
            });
        }

        connectTimer = setTimeout(() => {
            fail(new SandboxTimeout(`Timed out connecting to Sandbox after ${options.connectTimeoutMs}ms`));
        }, options.connectTimeoutMs);

        connectTimer.unref?.();

        request.on("socket", socket => {
            if (socket.connecting) {
                socket.once(isHttps ? "secureConnect" : "connect", () => cleanupTimers());
            } else {
                cleanupTimers();
            }
        });

        request.setTimeout(options.readTimeoutMs, () => {
            fail(new SandboxTimeout(`Timed out waiting for Sandbox after ${options.readTimeoutMs}ms`));
        });

        request.on("error", (error: NodeJS.ErrnoException) => {
            cleanupTimers();
            fail(classifyRequestError(error));
        });

        request.on("close", () => cleanupTimers());

        if (options.body !== undefined) {
            request.end(options.body);
        } else {
            request.end();
        }
    });
}
