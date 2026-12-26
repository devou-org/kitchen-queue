export type AIErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'SUBSCRIPTION_LOCKED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'AI_TIMEOUT'
  | 'AI_PROVIDER_ERROR'
  | 'DB_ERROR'
  | 'STREAM_INTERRUPTED'
  | 'INTERNAL_ERROR';

export class AIAgentError extends Error {
  readonly code: AIErrorCode;
  readonly userMessage: string;
  readonly statusCode: number;

  constructor(code: AIErrorCode, userMessage: string, technicalMessage?: string, statusCode = 400) {
    super(technicalMessage || userMessage);
    this.name = 'AIAgentError';
    this.code = code;
    this.userMessage = userMessage;
    this.statusCode = statusCode;
  }
}

export function classifyAIError(err: unknown): {
  code: AIErrorCode;
  userMessage: string;
  statusCode: number;
} {
  if (err instanceof AIAgentError) {
    return { code: err.code, userMessage: err.userMessage, statusCode: err.statusCode };
  }

  const raw = err instanceof Error ? err.message : String(err || 'Unknown error');
  const lower = raw.toLowerCase();

  if (lower.includes('timed out') || lower.includes('timeout') || lower.includes('abort')) {
    return {
      code: 'AI_TIMEOUT',
      userMessage: 'The request took too long to complete. Please try again or narrow the date range.',
      statusCode: 504,
    };
  }

  if (
    lower.includes('429') ||
    lower.includes('503') ||
    lower.includes('resource_exhausted') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('too many requests') ||
    lower.includes('rate limit') ||
    lower.includes('capacity') ||
    lower.includes('quota')
  ) {
    return {
      code: 'AI_PROVIDER_ERROR',
      userMessage: 'The AI is experiencing high demand right now. Please check back in a few minutes.',
      statusCode: 503,
    };
  }

  if (lower.includes('gemini')) {
    return {
      code: 'AI_PROVIDER_ERROR',
      userMessage: 'The AI service is temporarily unavailable. Please try again in a moment.',
      statusCode: 503,
    };
  }

  if (lower.includes('not found')) {
    return {
      code: 'NOT_FOUND',
      userMessage: raw,
      statusCode: 404,
    };
  }

  if (lower.includes('modified by another user') || lower.includes('conflict') || lower.includes('duplicate')) {
    return {
      code: 'CONFLICT',
      userMessage: 'This record was modified concurrently. Please refresh and try again.',
      statusCode: 409,
    };
  }

  if (lower.includes('permission') || lower.includes('unauthorized') || lower.includes('forbidden')) {
    return {
      code: 'FORBIDDEN',
      userMessage: 'You do not have permission to perform this operation.',
      statusCode: 403,
    };
  }

  if (
    lower.includes('econnrefused') ||
    lower.includes('relation') ||
    lower.includes('does not exist') ||
    lower.includes('syntax error at or near')
  ) {
    return {
      code: 'DB_ERROR',
      userMessage: 'A database error occurred while processing your request. Please try again shortly.',
      statusCode: 500,
    };
  }

  return {
    code: 'INTERNAL_ERROR',
    userMessage: 'Something went wrong while processing your request. Please try again.',
    statusCode: 500,
  };
}

