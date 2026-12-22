export class ApiError extends Error {
  constructor(
    /** 0 berarti server tidak terjangkau. */
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiOptions {
  headers?: () => Promise<Record<string, string>>;
  onError?: (error: ApiError) => void;
}

interface ErrorBody {
  error?: { code?: string; message?: string; requestId?: string };
}

const TIMEOUT_MS = 15_000;

/**
 * Semua aplikasi memanggil `/v1` di alamatnya sendiri, jadi tidak butuh CORS. Bentuk respons sudah
 * dicocokkan dengan kontrak di tes API, sehingga tidak diperiksa ulang di browser.
 */
export function createApi({ headers, onError }: ApiOptions = {}) {
  async function send(method: string, path: string, body?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(path, {
        method,
        headers: {
          ...(await headers?.()),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new ApiError(
        0,
        'OFFLINE',
        'Server tidak bisa dihubungi. Periksa internet, lalu ulangi.',
      );
    }
    const json: unknown = await response.json().catch(() => null);
    if (response.ok) return json;
    const { error } = (json ?? {}) as ErrorBody;
    throw new ApiError(
      response.status,
      error?.code ?? 'UNKNOWN',
      error?.message ?? 'Server sedang bermasalah. Coba lagi sebentar.',
      error?.requestId,
    );
  }

  return async function call<T = void>(method: string, path: string, body?: unknown): Promise<T> {
    try {
      return (await send(method, path, body)) as T;
    } catch (error) {
      if (error instanceof ApiError) onError?.(error);
      throw error;
    }
  };
}
export type Api = ReturnType<typeof createApi>;
