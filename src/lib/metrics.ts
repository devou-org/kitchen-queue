import {
  Registry,
  Counter,
  Histogram,
  collectDefaultMetrics,
} from 'prom-client';

const globalForMetrics = globalThis as unknown as {
  __promRegistry?: Registry;
  __promHttpDuration?: Histogram<'method' | 'route' | 'status'>;
  __promHttpRequestsTotal?: Counter<'method' | 'route' | 'status'>;
};

function createMetrics() {
  const register = new Registry();
  register.setDefaultLabels({
    app: process.env.APP_NAME || 'web',
  });
  collectDefaultMetrics({ register });

  const httpDuration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'Duration of HTTP requests in seconds',
    labelNames: ['method', 'route', 'status'],
    buckets: [0.05, 0.1, 0.3, 0.5, 1, 2, 5],
    registers: [register],
  });

  const httpRequestsTotal = new Counter({
    name: 'http_requests_total',
    help: 'Total number of HTTP requests',
    labelNames: ['method', 'route', 'status'],
    registers: [register],
  });

  return { register, httpDuration, httpRequestsTotal };
}

const metrics = globalForMetrics.__promRegistry
  ? {
      register: globalForMetrics.__promRegistry,
      httpDuration: globalForMetrics.__promHttpDuration!,
      httpRequestsTotal: globalForMetrics.__promHttpRequestsTotal!,
    }
  : createMetrics();

if (!globalForMetrics.__promRegistry) {
  globalForMetrics.__promRegistry = metrics.register;
  globalForMetrics.__promHttpDuration = metrics.httpDuration;
  globalForMetrics.__promHttpRequestsTotal = metrics.httpRequestsTotal;
}

export const { register, httpDuration, httpRequestsTotal } = metrics;

