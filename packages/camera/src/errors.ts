export type CameraErrorCode =
  'denied' | 'not-found' | 'in-use' | 'insecure' | 'disconnected' | 'not-ready' | 'unknown';

export class CameraError extends Error {
  constructor(
    readonly code: CameraErrorCode,
    options?: ErrorOptions,
  ) {
    super(`Kamera: ${code}`, options);
    this.name = 'CameraError';
  }
}

const byName: Record<string, CameraErrorCode> = {
  NotAllowedError: 'denied',
  SecurityError: 'denied',
  NotFoundError: 'not-found',
  OverconstrainedError: 'not-found',
  NotReadableError: 'in-use',
  AbortError: 'in-use',
};

export function toCameraError(error: unknown): CameraError {
  if (error instanceof CameraError) return error;
  const name = (error as { name?: string } | null)?.name ?? '';
  return new CameraError(byName[name] ?? 'unknown', { cause: error });
}
