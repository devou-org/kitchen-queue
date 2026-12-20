import { httpDuration, httpRequestsTotal } from '@/lib/metrics';
import { logger } from '@/lib/logger';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function withObservability<T extends (...args: any[]) => any>(
  route: string,
  handler: T,
): T {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wrapped = async (...args: any[]) => {
    const request = args[0] as { method?: string } | undefined;
    const method = request?.method || 'UNKNOWN';
    const start = process.hrtime.bigint();

    try {
      const response = await handler(...args);
      const durationSeconds =
        Number(process.hrtime.bigint() - start) / 1_000_000_000;
      const durationMs = Math.round(durationSeconds * 1000 * 100) / 100;
      const status = String(
        response && typeof response === 'object' && 'status' in response
          ? response.status
          : 200,
      );

      httpDuration.observe({ method, route, status }, durationSeconds);
      httpRequestsTotal.inc({ method, route, status });
      logger.info('http request', { method, route, status, durationMs });

      return response;
    } catch (error) {
      const durationSeconds =
        Number(process.hrtime.bigint() - start) / 1_000_000_000;
      const durationMs = Math.round(durationSeconds * 1000 * 100) / 100;
      const status = '500';

      httpDuration.observe({ method, route, status }, durationSeconds);
      httpRequestsTotal.inc({ method, route, status });
      logger.error('http request error', {
        method,
        route,
        status,
        durationMs,
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      });

      throw error;
    }
  };

  return wrapped as T;
}

