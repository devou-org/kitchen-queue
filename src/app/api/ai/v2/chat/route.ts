import { NextRequest, NextResponse } from 'next/server';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
  type UIMessage,
} from 'ai';
import { pool } from '@/lib/db';
import { withObservability } from '@/lib/observability';
import { AIRepository } from '@/modules/ai/ai.repository';
import { createDefaultAIModuleRegistry } from '@/modules/ai/registry/ai-module.registry';
import { AIAccessControlService } from '@/modules/ai/security/ai-access-control.service';
import { classifyAIError } from '@/modules/ai/errors/ai-error-handler';
import {
  buildAuthorizedAISDKTools,
  getISTBusinessDate,
  getLowestThinkingProviderOptions,
} from '@/modules/ai/v2/ai-tools.adapter';
import { selectActiveToolNamesForTurn } from '@/modules/ai/v2/ai-module-selector';
import {
  getOrCreateV2Session,
  loadSessionUIMessages,
  mergeClientTurnWithDBHistory,
  saveSessionUIMessages,
} from '@/modules/ai/v2/ai-chat-store';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ANALYST_REQUEST_TYPE = 'BUSINESS_ANALYST_CHAT';
const sharedRegistry = createDefaultAIModuleRegistry();

const ANALYST_SYSTEM_INSTRUCTION = `You are Qdine AI Assistant for restaurant operations and analytics.
Rules:
1. Never invent numbers, dates, or business data. Use tools only.
2. Call the FEWEST tools needed—usually ONE tool—and do NOT fetch extra data the user did not ask for.
3. Only call mutating tools when the user explicitly asks to create, update, or delete an item. Never retry a denied tool.
4. Format currency in INR (₹) and durations in HH:MM. Keep answers brief (1-3 sentences) since tables/charts render automatically.`;

async function _POST(request: NextRequest) {
  const startTime = Date.now();
  let settled = false;
  let quotaReserved = false;
  let restaurantIdForLog: string | undefined;
  let modelForLog = 'gemini-flash-latest';
  let estimatedInputTokens = 1000;

  const settleCreditsOnce = async (params: {
    status: 'SUCCESS' | 'ERROR';
    inputTokens?: number;
    outputTokens?: number;
    errorCode?: string;
    errorMessage?: string;
  }) => {
    if (settled || !quotaReserved) return;
    settled = true;

    const inTok = params.inputTokens ?? estimatedInputTokens;
    const outTok = params.outputTokens ?? 0;
    await AIRepository.logRequestUsage({
      restaurantId: restaurantIdForLog,
      requestType: ANALYST_REQUEST_TYPE,
      model: modelForLog,
      inputTokens: inTok,
      outputTokens: outTok,
      totalTokens: inTok + outTok,
      status: params.status,
      errorCode: params.errorCode || null,
      errorMessage: params.errorMessage || null,
      responseTimeMs: Date.now() - startTime,
    }).catch((err) => {
      console.error('Failed to settle AI credits:', err);
    });
  };

  try {
    const approvalSecret = process.env.TOOL_APPROVAL_SECRET;
    if (!approvalSecret || approvalSecret.length < 32) {
      return NextResponse.json(
        { success: false, error: 'TOOL_APPROVAL_SECRET must be configured and at least 32 characters.' },
        { status: 500 }
      );
    }

    const auth = await AIAccessControlService.resolveRequestAuth(request);
    if (auth.errorResponse || !auth.restaurantId) {
      return auth.errorResponse || NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    const restaurantId = auth.restaurantId;
    const userId = auth.userId || 'admin';
    restaurantIdForLog = restaurantId;

    const creditData = await AIRepository.getRestaurantAICredits(restaurantId);
    if (creditData.remaining_credits <= 0 || creditData.used_credits >= creditData.allocated_credits) {
      return NextResponse.json(
        {
          success: false,
          creditsExhausted: true,
          error: 'Credits used fully. If you want more, buy credits from admin. Credits reset every month.',
        },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const clientMessages: UIMessage[] = Array.isArray(body?.messages) ? body.messages : [];
    const requestedSessionId: string | undefined =
      typeof body?.sessionId === 'string' && body.sessionId ? body.sessionId : undefined;

    const [sessionId, accessProfile, globalConfig, maxOutputTokens] = await Promise.all([
      getOrCreateV2Session(restaurantId, requestedSessionId),
      AIAccessControlService.getAccessProfile({
        restaurantId,
        isAdmin: Boolean(auth.isAdmin),
        permissions: auth.permissions,
      }),
      AIRepository.getGlobalConfig(),
      AIRepository.getMaxOutputTokens(ANALYST_REQUEST_TYPE, 10000),
    ]);

    modelForLog = (globalConfig.model || 'gemini-flash-latest').replace(/^models\//, '');

    const dbMessages = await loadSessionUIMessages(sessionId, restaurantId, 30);
    const { messages: mergedMessages, titleHint } = await mergeClientTurnWithDBHistory({
      dbMessages,
      clientMessages,
      restaurantId,
      userId,
      accessProfile,
    });

    const historyCharCount = JSON.stringify(mergedMessages).length;
    estimatedInputTokens = Math.ceil((historyCharCount + 4000) / 4);
    const reservation = await AIRepository.atomicCheckAndReserveQuota(estimatedInputTokens);
    if (!reservation.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: reservation.code || 'QUOTA_EXCEEDED',
          error: 'AI Analyst is temporarily unavailable due to daily usage quota limits. Please try again later.',
        },
        { status: 429 }
      );
    }
    quotaReserved = true;

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY environment variable is not configured.');
    }

    const allModules = sharedRegistry.getAllModuleNames();
    const { allowed: allowedModules, locked: lockedModules } = AIAccessControlService.filterAuthorizedModules(
      allModules,
      accessProfile
    );

    const { tools, toolApproval } = buildAuthorizedAISDKTools({
      registry: sharedRegistry,
      allowedModules,
      accessProfile,
      restaurantId,
      userId,
      sessionId,
    });

    const validatedMessages = await validateUIMessages({
      messages: mergedMessages,
      tools,
    });

    const lastUserMsg = [...validatedMessages].reverse().find((m) => m.role === 'user');
    const promptText = (lastUserMsg?.parts || [])
      .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
      .map((p) => p.text)
      .join(' ');
    const { activeTools } = selectActiveToolNamesForTurn({
      promptText,
      history: validatedMessages.slice(0, -1),
      registry: sharedRegistry,
      allowedModules,
      accessProfile,
    });

    const todayDate = getISTBusinessDate();
    const lockedNote =
      lockedModules.length > 0
        ? `\nLocked modules: ${lockedModules.join(', ')}.`
        : '';
    const dynamicSystemInstruction = `${ANALYST_SYSTEM_INSTRUCTION}\nToday (Asia/Kolkata): ${todayDate} | Plan: ${accessProfile.billingTier}${lockedNote}`;

    const google = createGoogleGenerativeAI({ apiKey });
    let capturedUsage: { inputTokens?: number; outputTokens?: number } = {};
    let streamError: unknown = null;

    const result = streamText({
      model: google(modelForLog),
      system: dynamicSystemInstruction,
      messages: await convertToModelMessages(validatedMessages),
      tools,
      activeTools,
      toolApproval,
      experimental_toolApprovalSecret: process.env.TOOL_APPROVAL_SECRET,
      stopWhen: isStepCount(5),
      maxOutputTokens,
      abortSignal: request.signal,
      providerOptions: getLowestThinkingProviderOptions(modelForLog),
      onEnd: async ({ usage }) => {
        capturedUsage = {
          inputTokens: usage?.inputTokens,
          outputTokens: usage?.outputTokens,
        };
        await settleCreditsOnce({
          status: 'SUCCESS',
          inputTokens: usage?.inputTokens,
          outputTokens: usage?.outputTokens,
        });
      },
      onAbort: async ({ steps }) => {
        const lastUsage = steps?.[steps.length - 1]?.usage;
        await settleCreditsOnce({
          status: 'ERROR',
          inputTokens: lastUsage?.inputTokens ?? 0,
          outputTokens: lastUsage?.outputTokens ?? 0,
          errorCode: 'ABORTED',
          errorMessage: 'Client disconnected or request aborted',
        });
      },
      onError: async ({ error }) => {
        streamError = error;
        const classified = classifyAIError(error);
        await settleCreditsOnce({
          status: 'ERROR',
          inputTokens: estimatedInputTokens,
          outputTokens: 0,
          errorCode: classified.code,
          errorMessage: (error as any)?.message || classified.userMessage,
        });
      },
    });

    const uiStream = toUIMessageStream({
      stream: result.stream,
      originalMessages: mergedMessages,
      onEnd: async ({ messages, isAborted }) => {
        const totalTokens = (capturedUsage.inputTokens ?? 0) + (capturedUsage.outputTokens ?? 0);
        await saveSessionUIMessages({
          sessionId,
          restaurantId,
          messages,
          totalTokens,
          titleHint,
        });

        if (isAborted) {
          await settleCreditsOnce({
            status: 'ERROR',
            inputTokens: capturedUsage.inputTokens ?? 0,
            outputTokens: capturedUsage.outputTokens ?? 0,
            errorCode: 'ABORTED',
            errorMessage: 'Client disconnected mid-stream',
          });
        } else if (streamError) {
          const classified = classifyAIError(streamError);
          await settleCreditsOnce({
            status: 'ERROR',
            inputTokens: estimatedInputTokens,
            outputTokens: 0,
            errorCode: classified.code,
            errorMessage: (streamError as any)?.message || classified.userMessage,
          });
        } else {
          await settleCreditsOnce({
            status: 'SUCCESS',
            inputTokens: capturedUsage.inputTokens,
            outputTokens: capturedUsage.outputTokens,
          });
        }
      },
    });

    return createUIMessageStreamResponse({
      stream: uiStream,
      headers: {
        'x-ai-session-id': sessionId,
      },
    });
  } catch (err: unknown) {
    const classified = classifyAIError(err);
    await settleCreditsOnce({
      status: 'ERROR',
      inputTokens: estimatedInputTokens,
      outputTokens: 0,
      errorCode: classified.code,
      errorMessage: (err as any)?.message || classified.userMessage,
    });
    return NextResponse.json(
      { success: false, code: classified.code, error: classified.userMessage },
      { status: classified.statusCode }
    );
  }
}

async function _GET(request: NextRequest) {
  try {
    const auth = await AIAccessControlService.resolveRequestAuth(request);
    if (auth.errorResponse || !auth.restaurantId) {
      return auth.errorResponse || NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get('sessionId');

    if (sessionId) {
      const messages = await loadSessionUIMessages(sessionId, auth.restaurantId, 50);
      return NextResponse.json({ success: true, messages });
    }

    const sessionsRes = await pool.query(
      `SELECT id, title, created_at, updated_at
       FROM ai_chat_sessions
       WHERE restaurant_id = $1
       ORDER BY updated_at DESC
       LIMIT 20`,
      [auth.restaurantId]
    );
    return NextResponse.json({ success: true, sessions: sessionsRes.rows });
  } catch (err: unknown) {
    const classified = classifyAIError(err);
    return NextResponse.json(
      { success: false, code: classified.code, error: classified.userMessage },
      { status: classified.statusCode }
    );
  }
}

async function _DELETE(request: NextRequest) {
  try {
    const auth = await AIAccessControlService.resolveRequestAuth(request);
    if (auth.errorResponse || !auth.restaurantId) {
      return auth.errorResponse || NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get('sessionId');

    if (sessionId) {
      await pool.query(`DELETE FROM ai_chat_sessions WHERE id = $1 AND restaurant_id = $2`, [
        sessionId,
        auth.restaurantId,
      ]);
    } else {
      await pool.query(`DELETE FROM ai_chat_sessions WHERE restaurant_id = $1`, [auth.restaurantId]);
    }

    return NextResponse.json({ success: true, message: 'Chat history deleted successfully' });
  } catch (err: unknown) {
    const classified = classifyAIError(err);
    return NextResponse.json(
      { success: false, code: classified.code, error: classified.userMessage },
      { status: classified.statusCode }
    );
  }
}

export const POST = withObservability('/api/ai/v2/chat', _POST);
export const GET = withObservability('/api/ai/v2/chat', _GET);
export const DELETE = withObservability('/api/ai/v2/chat', _DELETE);

