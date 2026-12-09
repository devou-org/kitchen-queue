import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AIModuleName, AIToolEntry } from '../modules/ai-module.interface';

export interface CachedToolVector {
  hash: string;
  model: string;
  vector: number[];
}

export interface ToolSelectionOptions {
  k?: number;
  threshold?: number;
  stickyTools?: string[];
  alwaysOnTools?: string[];
  apiKey?: string;
  signal?: AbortSignal;
}

export interface ToolSelectionResult {
  tools: AIToolEntry[];
  selectedNames: string[];
  topScore: number;
  topScores: Array<{ name: string; score: number }>;
  latencyMs: number;
  usedFallback: boolean;
}

export const SEARCH_TOOLS_DECLARATION = {
  name: 'search_tools',
  description:
    'Search for additional authorized restaurant tools ONLY when none of the currently provided tools can answer the user request.',
  parameters: {
    type: 'OBJECT',
    properties: {
      query: { type: 'STRING', description: 'Describe the capability or data needed' },
    },
    required: ['query'],
  },
};

const EMBEDDING_MODELS = ['text-embedding-004', 'gemini-embedding-001'];
const DEFAULT_ALWAYS_ON = ['searchRestaurantKnowledge'];

export function buildToolEmbeddingText(entry: AIToolEntry): string {
  const examples = (entry.metadata?.examples || []).join(' | ');
  const notFor = entry.metadata?.notFor || 'N/A';
  return [
    `Tool: ${entry.name}`,
    `Module: ${entry.module}`,
    `Purpose: ${entry.declaration?.description || ''}`,
    `Example questions: ${examples}`,
    `Not for: ${notFor}`,
  ].join('\n');
}

export function hashText(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

function getCacheFilePath(): string {
  const projectCacheDir = path.join(process.cwd(), '.cache');
  try {
    if (!fs.existsSync(projectCacheDir)) {
      fs.mkdirSync(projectCacheDir, { recursive: true });
    }
    return path.join(projectCacheDir, 'ai-tool-embeddings.json');
  } catch {
    return path.join(os.tmpdir(), 'qdine-ai-tool-embeddings.json');
  }
}

export class AIToolSelectorService {
  private static vectorIndex = new Map<string, CachedToolVector>();
  private static activeModel = EMBEDDING_MODELS[0];
  private static indexPromise: Promise<void> | null = null;
  private static cacheLoaded = false;

  private static loadDiskCache(): Record<string, CachedToolVector> {
    try {
      const cachePath = getCacheFilePath();
      if (fs.existsSync(cachePath)) {
        const raw = fs.readFileSync(cachePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      }
    } catch {
      // Ignore corrupt/unreadable cache
    }
    return {};
  }

  private static saveDiskCache(data: Record<string, CachedToolVector>): void {
    try {
      const cachePath = getCacheFilePath();
      fs.writeFileSync(cachePath, JSON.stringify(data), 'utf8');
    } catch {
      // Ignore read-only filesystem errors
    }
  }

  static async embedTexts(
    texts: string[],
    apiKey: string,
    signal?: AbortSignal
  ): Promise<{ vectors: number[][]; model: string }> {
    if (texts.length === 0) return { vectors: [], model: this.activeModel };

    const modelsToTry = [
      this.activeModel,
      ...EMBEDDING_MODELS.filter((m) => m !== this.activeModel),
    ];

    let lastErr: any = null;
    for (const model of modelsToTry) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        const onAbort = () => controller.abort();
        signal?.addEventListener('abort', onAbort, { once: true });

        try {
          if (texts.length === 1) {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent?key=${apiKey}`;
            const res = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({
                model: `models/${model}`,
                content: { parts: [{ text: texts[0] }] },
              }),
            });
            if (!res.ok) {
              const errText = await res.text().catch(() => '');
              throw new Error(`Embedding ${model} HTTP ${res.status}: ${errText}`);
            }
            const json = await res.json();
            const values = json?.embedding?.values;
            if (!Array.isArray(values)) {
              throw new Error(`Embedding ${model} returned invalid vector`);
            }
            this.activeModel = model;
            return { vectors: [values], model };
          }

          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents?key=${apiKey}`;
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              requests: texts.map((text) => ({
                model: `models/${model}`,
                content: { parts: [{ text }] },
              })),
            }),
          });
          if (!res.ok) {
            const errText = await res.text().catch(() => '');
            throw new Error(`Batch embedding ${model} HTTP ${res.status}: ${errText}`);
          }
          const json = await res.json();
          const vectors = (json?.embeddings || []).map((e: any) => e?.values || []);
          if (vectors.length !== texts.length || vectors.some((v: number[]) => v.length === 0)) {
            throw new Error(`Batch embedding ${model} returned incomplete vectors`);
          }
          this.activeModel = model;
          return { vectors, model };
        } finally {
          clearTimeout(timeout);
          signal?.removeEventListener('abort', onAbort);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' && signal?.aborted) throw err;
        lastErr = err;
      }
    }

    throw lastErr || new Error('Failed to generate embeddings');
  }

  static async buildToolIndex(entries: AIToolEntry[], apiKey?: string): Promise<void> {
    const resolvedKey = apiKey || process.env.GEMINI_API_KEY;
    if (!resolvedKey || entries.length === 0) return;

    if (!this.cacheLoaded) {
      const disk = this.loadDiskCache();
      for (const [name, cached] of Object.entries(disk)) {
        if (cached?.hash && Array.isArray(cached.vector) && cached.vector.length > 0) {
          this.vectorIndex.set(name, cached);
        }
      }
      this.cacheLoaded = true;
    }

    const toEmbed: Array<{ entry: AIToolEntry; hash: string; text: string }> = [];
    for (const entry of entries) {
      const text = buildToolEmbeddingText(entry);
      const hash = hashText(text);
      const existing = this.vectorIndex.get(entry.name);
      if (!existing || existing.hash !== hash) {
        toEmbed.push({ entry, hash, text });
      }
    }

    if (toEmbed.length === 0) return;

    const { vectors, model } = await this.embedTexts(
      toEmbed.map((item) => item.text),
      resolvedKey
    );

    toEmbed.forEach((item, idx) => {
      this.vectorIndex.set(item.entry.name, {
        hash: item.hash,
        model,
        vector: vectors[idx],
      });
    });

    const serializable: Record<string, CachedToolVector> = {};
    for (const [name, vec] of this.vectorIndex.entries()) {
      serializable[name] = vec;
    }
    this.saveDiskCache(serializable);
    console.log(`[AI Tool Selector] Embedded ${toEmbed.length} tool(s) using ${model}`);
  }

  static async ensureToolIndex(entries: AIToolEntry[], apiKey?: string): Promise<void> {
    if (!this.indexPromise) {
      this.indexPromise = this.buildToolIndex(entries, apiKey).catch((err) => {
        console.warn('[AI Tool Selector] Index build failed:', err?.message || err);
      }).finally(() => {
        this.indexPromise = null;
      });
    }
    await this.indexPromise;
  }

  static async selectTools(
    query: string,
    authorizedTools: AIToolEntry[],
    opts: ToolSelectionOptions = {}
  ): Promise<ToolSelectionResult> {
    const t0 = Date.now();
    const k = opts.k ?? 12;
    const threshold = opts.threshold ?? 0.38;
    const alwaysOnSet = new Set(opts.alwaysOnTools || DEFAULT_ALWAYS_ON);
    const stickySet = new Set(opts.stickyTools || []);
    const apiKey = opts.apiKey || process.env.GEMINI_API_KEY;

    if (authorizedTools.length === 0) {
      return {
        tools: [],
        selectedNames: [],
        topScore: 0,
        topScores: [],
        latencyMs: Date.now() - t0,
        usedFallback: false,
      };
    }

    if (authorizedTools.length <= k || !apiKey) {
      return {
        tools: authorizedTools,
        selectedNames: authorizedTools.map((t) => t.name),
        topScore: 1,
        topScores: authorizedTools.slice(0, 5).map((t) => ({ name: t.name, score: 1 })),
        latencyMs: Date.now() - t0,
        usedFallback: !apiKey,
      };
    }

    try {
      await this.ensureToolIndex(authorizedTools, apiKey);
      const { vectors } = await this.embedTexts([query], apiKey, opts.signal);
      const queryVec = vectors[0];

      const scored = authorizedTools.map((entry) => {
        const cached = this.vectorIndex.get(entry.name);
        const score = cached ? cosineSimilarity(queryVec, cached.vector) : 0;
        return { entry, score };
      });
      scored.sort((a, b) => b.score - a.score);

      const topScore = scored[0]?.score ?? 0;
      const topScores = scored.slice(0, 5).map((s) => ({
        name: s.entry.name,
        score: Math.round(s.score * 1000) / 1000,
      }));

      let selectedMap = new Map<string, AIToolEntry>();
      let usedFallback = false;

      if (topScore < threshold) {
        usedFallback = true;
        // Fallback: all authorized tools from the top 2 scoring modules
        const topModules: AIModuleName[] = [];
        for (const item of scored) {
          if (!topModules.includes(item.entry.module)) {
            topModules.push(item.entry.module);
          }
          if (topModules.length >= 2) break;
        }
        const moduleSet = new Set(topModules);
        for (const entry of authorizedTools) {
          if (moduleSet.has(entry.module)) {
            selectedMap.set(entry.name, entry);
          }
        }
        if (selectedMap.size === 0) {
          authorizedTools.forEach((entry) => selectedMap.set(entry.name, entry));
        }
      } else {
        for (const item of scored.slice(0, k)) {
          selectedMap.set(item.entry.name, item.entry);
        }
      }

      // Add always-on tools and sticky session tools (only if authorized)
      for (const entry of authorizedTools) {
        if (alwaysOnSet.has(entry.name) || stickySet.has(entry.name)) {
          selectedMap.set(entry.name, entry);
        }
      }

      const selectedTools = Array.from(selectedMap.values());
      const selectedNames = selectedTools.map((t) => t.name);
      const latencyMs = Date.now() - t0;

      console.log(
        `[AI Tool Selector] selected=${selectedNames.length}/${authorizedTools.length} fallback=${usedFallback} latency=${latencyMs}ms top=${topScores
          .map((s) => `${s.name}:${s.score}`)
          .join(', ')} tools=[${selectedNames.join(', ')}]`
      );

      return {
        tools: selectedTools,
        selectedNames,
        topScore,
        topScores,
        latencyMs,
        usedFallback,
      };
    } catch (err: any) {
      if (err?.name === 'AbortError' && opts.signal?.aborted) throw err;
      const latencyMs = Date.now() - t0;
      console.warn(
        `[AI Tool Selector] Falling back to all authorized tools (${authorizedTools.length}) after ${latencyMs}ms:`,
        err?.message || err
      );
      return {
        tools: authorizedTools,
        selectedNames: authorizedTools.map((t) => t.name),
        topScore: 0,
        topScores: [],
        latencyMs,
        usedFallback: true,
      };
    }
  }
}

