import { isToolUIPart, type UIMessage } from 'ai';
import type { AIModuleName } from '../modules/ai-module.interface';
import type { AIModuleRegistry } from '../registry/ai-module.registry';
import type { RestaurantAccessProfile } from '../security/ai-access-control.service';

const MODULE_KEYWORDS: Array<{ module: AIModuleName; pattern: RegExp }> = [
  {
    module: 'sales',
    pattern: /\b(sales?|sell|sold|revenue|aov|average\s*order|cancel(?:lation|led)?|top\s*\d*|best\s*selling|bottom|worst|hourly|peak|rush|trend|compare|period|category\s*(?:performance|breakdown|sales)|prep|forecast|demand)\b/i,
  },
  {
    module: 'products',
    pattern: /\b(product|menu|item|dish|dishes|category|categories|price|catalog|add\s+(?:a\s+)?(?:new\s+)?(?:product|category)|create\s+(?:a\s+)?(?:new\s+)?(?:product|category|menu)|update\s+(?:the\s+)?price|delete\s+(?:the\s+)?(?:product|category))\b/i,
  },
  {
    module: 'orders',
    pattern: /\b(orders?|ticket|kitchen|kot|prep\s*time|waiting\s*time|lifecycle|bottleneck|delayed|on[- ]time)\b/i,
  },
  {
    module: 'inventory',
    pattern: /\b(inventory|stock|ingredient|ingredients|low\s*stock|out\s*of\s*stock|restock|buffer|sugar|supply)\b/i,
  },
  {
    module: 'finance',
    pattern: /\b(finance|financial|expense|expenses|ledger|transaction|transactions|profit|margin|till|reconciliation|cash|gst|tax)\b/i,
  },
  {
    module: 'tables',
    pattern: /\b(table|tables|occupancy|turnover|turn\s*time|utilization|seating|capacity|party\s*size|vacant|occupied)\b/i,
  },
  {
    module: 'knowledge',
    pattern: /\b(operating\s*hours?|open(?:ing)?\s*hours?|staff\s*count|restaurant\s*(?:info|details|settings|hours))\b/i,
  },
  {
    module: 'external',
    pattern: /\b(weather|rain|temperature|forecast|holiday|holidays|festival|prep|plan\s*prep)\b/i,
  },
];

const FOLLOW_UP_PATTERN = /\b(and\s+what\s+about|what\s+about|also|too|their|them|those|that|it|previous|same)\b/i;

/**
 * Selects relevant authorized modules for the current turn using lightweight keyword matching,
 * preserving modules from previous turns on follow-ups, and falling back to all authorized modules
 * if no specific module matches.
 */
export function selectActiveToolNamesForTurn(params: {
  promptText: string;
  history: UIMessage[];
  registry: AIModuleRegistry;
  allowedModules: AIModuleName[];
  accessProfile: RestaurantAccessProfile;
}): { activeTools: string[]; selectedModules: AIModuleName[]; usedFallback: boolean } {
  const { promptText, history, registry, allowedModules, accessProfile } = params;
  const allowedSet = new Set<AIModuleName>(allowedModules);

  const matched = new Set<AIModuleName>();
  for (const rule of MODULE_KEYWORDS) {
    if (allowedSet.has(rule.module) && rule.pattern.test(promptText)) {
      matched.add(rule.module);
    }
  }

  // On follow-up cues or short ambiguous turns, include modules from prior tool calls in history
  const isFollowUp = FOLLOW_UP_PATTERN.test(promptText) || promptText.trim().length < 45;
  if (isFollowUp || matched.size === 0) {
    const priorToolNames = new Set<string>();
    for (const msg of history) {
      for (const part of msg.parts || []) {
        if (isToolUIPart(part)) {
          const name = part.type === 'dynamic-tool' ? (part as any).toolName : part.type.slice(5);
          if (name) priorToolNames.add(name);
        }
      }
    }
    if (priorToolNames.size > 0) {
      for (const mod of allowedModules) {
        const entries = registry.getAuthorizedToolEntries([mod], accessProfile);
        if (entries.some((e) => priorToolNames.has(e.name))) {
          matched.add(mod);
        }
      }
    }
  }

  const usedFallback = matched.size === 0;
  const selectedModules = usedFallback ? allowedModules : Array.from(matched);
  const activeEntries = registry.getAuthorizedToolEntries(selectedModules, accessProfile);

  return {
    activeTools: activeEntries.map((e) => e.name),
    selectedModules,
    usedFallback,
  };
}

