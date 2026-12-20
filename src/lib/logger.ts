import winston from 'winston';
import LokiTransport from 'winston-loki';

const REDACTED_KEYS = new Set(['password', 'token', 'authorization', 'cookie']);

function redactSensitive(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactSensitive);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = REDACTED_KEYS.has(k.toLowerCase()) ? '[REDACTED]' : redactSensitive(v);
    }
    return out;
  }
  return value;
}

const redactFormat = winston.format((info) => {
  for (const [k, v] of Object.entries(info)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) {
      info[k] = '[REDACTED]';
    } else if (v && typeof v === 'object') {
      info[k] = redactSensitive(v);
    }
  }
  return info;
});

const globalForLogger = globalThis as unknown as {
  __winstonLogger?: winston.Logger;
};

function createLogger(): winston.Logger {
  const app = process.env.APP_NAME || 'web';
  const env = process.env.NODE_ENV || 'development';
  const transports: winston.transport[] = [
    new winston.transports.Console({
      format: winston.format.combine(
        redactFormat(),
        winston.format.timestamp(),
        winston.format.json(),
      ),
    }),
  ];

  if (process.env.LOKI_URL) {
    transports.push(
      new LokiTransport({
        host: process.env.LOKI_URL,
        labels: {
          job: 'nextjs',
          app,
          env,
          ...(process.env.LOKI_HOST_LABEL ? { host: process.env.LOKI_HOST_LABEL } : {}),
        },
        json: true,
        batching: true,
        interval: 5,
        onConnectionError: (err) => console.error('Loki error', err),
      }),
    );
  }

  return winston.createLogger({
    level: process.env.LOG_LEVEL || 'info',
    defaultMeta: { app, env },
    format: winston.format.combine(
      redactFormat(),
      winston.format.timestamp(),
      winston.format.json(),
    ),
    transports,
  });
}

export const logger = globalForLogger.__winstonLogger ?? createLogger();

if (!globalForLogger.__winstonLogger) {
  globalForLogger.__winstonLogger = logger;
}
