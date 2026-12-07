import {
  BaseCheckpointSaver,
  Checkpoint,
  CheckpointListOptions,
  CheckpointMetadata,
  CheckpointPendingWrite,
  CheckpointTuple,
  ChannelVersions,
  PendingWrite,
  WRITES_IDX_MAP,
  compareWritesSortKeys,
  writesSortKey,
} from '@langchain/langgraph-checkpoint';
import type { RunnableConfig } from '@langchain/core/runnables';
import { pool } from '@/lib/db';

let schemaEnsured = false;

async function ensureCheckpointSchema(): Promise<void> {
  if (schemaEnsured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_langgraph_checkpoints (
      thread_id TEXT NOT NULL,
      checkpoint_ns TEXT NOT NULL DEFAULT '',
      checkpoint_id TEXT NOT NULL,
      parent_checkpoint_id TEXT NULL,
      type TEXT NULL,
      checkpoint BYTEA NOT NULL,
      metadata BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
    );
    CREATE INDEX IF NOT EXISTS idx_ai_langgraph_checkpoints_thread_ns
      ON ai_langgraph_checkpoints (thread_id, checkpoint_ns, created_at DESC);
    CREATE TABLE IF NOT EXISTS ai_langgraph_writes (
      thread_id TEXT NOT NULL,
      checkpoint_ns TEXT NOT NULL DEFAULT '',
      checkpoint_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      channel TEXT NOT NULL,
      type TEXT NULL,
      value BYTEA NOT NULL,
      task_path TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
    );
  `);
  schemaEnsured = true;
}

export class PostgresCheckpointSaver extends BaseCheckpointSaver {
  async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    await ensureCheckpointSchema();
    const threadId = config.configurable?.thread_id as string | undefined;
    const checkpointNs = (config.configurable?.checkpoint_ns as string) || '';
    const checkpointId = config.configurable?.checkpoint_id as string | undefined;

    if (!threadId) return undefined;

    const res = checkpointId
      ? await pool.query(
          `SELECT thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, type, checkpoint, metadata
           FROM ai_langgraph_checkpoints
           WHERE thread_id = $1 AND checkpoint_ns = $2 AND checkpoint_id = $3
           LIMIT 1`,
          [threadId, checkpointNs, checkpointId]
        )
      : await pool.query(
          `SELECT thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, type, checkpoint, metadata
           FROM ai_langgraph_checkpoints
           WHERE thread_id = $1 AND checkpoint_ns = $2
           ORDER BY checkpoint_id DESC
           LIMIT 1`,
          [threadId, checkpointNs]
        );

    const row = res.rows[0];
    if (!row) return undefined;

    const checkpoint = (await this.serde.loadsTyped(
      row.type || 'json',
      new Uint8Array(row.checkpoint)
    )) as Checkpoint;

    const metadata = (await this.serde.loadsTyped(
      row.type || 'json',
      new Uint8Array(row.metadata)
    )) as CheckpointMetadata;

    const writesRes = await pool.query(
      `SELECT task_id, idx, channel, type, value, task_path
       FROM ai_langgraph_writes
       WHERE thread_id = $1 AND checkpoint_ns = $2 AND checkpoint_id = $3`,
      [row.thread_id, row.checkpoint_ns, row.checkpoint_id]
    );

    const sortedWrites = [...writesRes.rows].sort((a, b) =>
      compareWritesSortKeys(
        writesSortKey(a.task_path || '', a.task_id, Number(a.idx)),
        writesSortKey(b.task_path || '', b.task_id, Number(b.idx))
      )
    );

    const pendingWrites: CheckpointPendingWrite[] = await Promise.all(
      sortedWrites.map(async (w) => {
        const val = await this.serde.loadsTyped(w.type || 'json', new Uint8Array(w.value));
        return [w.task_id, w.channel, val] as CheckpointPendingWrite;
      })
    );

    return {
      config: {
        configurable: {
          thread_id: row.thread_id,
          checkpoint_ns: row.checkpoint_ns,
          checkpoint_id: row.checkpoint_id,
        },
      },
      checkpoint,
      metadata,
      parentConfig: row.parent_checkpoint_id
        ? {
            configurable: {
              thread_id: row.thread_id,
              checkpoint_ns: row.checkpoint_ns,
              checkpoint_id: row.parent_checkpoint_id,
            },
          }
        : undefined,
      pendingWrites,
    };
  }

  async *list(
    config: RunnableConfig,
    options?: CheckpointListOptions
  ): AsyncGenerator<CheckpointTuple> {
    await ensureCheckpointSchema();
    const threadId = config.configurable?.thread_id as string | undefined;
    const checkpointNs = config.configurable?.checkpoint_ns as string | undefined;
    const beforeId = options?.before?.configurable?.checkpoint_id as string | undefined;
    const limit = options?.limit ?? 20;

    if (!threadId) return;

    const conditions = ['thread_id = $1'];
    const params: any[] = [threadId];

    if (checkpointNs !== undefined) {
      params.push(checkpointNs);
      conditions.push(`checkpoint_ns = $${params.length}`);
    }
    if (beforeId) {
      params.push(beforeId);
      conditions.push(`checkpoint_id < $${params.length}`);
    }
    params.push(limit);

    const res = await pool.query(
      `SELECT thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, type, checkpoint, metadata
       FROM ai_langgraph_checkpoints
       WHERE ${conditions.join(' AND ')}
       ORDER BY checkpoint_id DESC
       LIMIT $${params.length}`,
      params
    );

    for (const row of res.rows) {
      const checkpoint = (await this.serde.loadsTyped(
        row.type || 'json',
        new Uint8Array(row.checkpoint)
      )) as Checkpoint;
      const metadata = (await this.serde.loadsTyped(
        row.type || 'json',
        new Uint8Array(row.metadata)
      )) as CheckpointMetadata;

      yield {
        config: {
          configurable: {
            thread_id: row.thread_id,
            checkpoint_ns: row.checkpoint_ns,
            checkpoint_id: row.checkpoint_id,
          },
        },
        checkpoint,
        metadata,
        parentConfig: row.parent_checkpoint_id
          ? {
              configurable: {
                thread_id: row.thread_id,
                checkpoint_ns: row.checkpoint_ns,
                checkpoint_id: row.parent_checkpoint_id,
              },
            }
          : undefined,
      };
    }
  }

  async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
    _newVersions: ChannelVersions
  ): Promise<RunnableConfig> {
    await ensureCheckpointSchema();
    const threadId = config.configurable?.thread_id as string;
    const checkpointNs = (config.configurable?.checkpoint_ns as string) || '';
    const parentCheckpointId = (config.configurable?.checkpoint_id as string) || null;

    const [type, serializedCheckpoint] = await this.serde.dumpsTyped(checkpoint);
    const [, serializedMetadata] = await this.serde.dumpsTyped(metadata);

    await pool.query(
      `INSERT INTO ai_langgraph_checkpoints
         (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, type, checkpoint, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (thread_id, checkpoint_ns, checkpoint_id)
       DO UPDATE SET type = EXCLUDED.type, checkpoint = EXCLUDED.checkpoint, metadata = EXCLUDED.metadata`,
      [
        threadId,
        checkpointNs,
        checkpoint.id,
        parentCheckpointId,
        type,
        Buffer.from(serializedCheckpoint),
        Buffer.from(serializedMetadata),
      ]
    );

    return {
      configurable: {
        thread_id: threadId,
        checkpoint_ns: checkpointNs,
        checkpoint_id: checkpoint.id,
      },
    };
  }

  async putWrites(
    config: RunnableConfig,
    writes: PendingWrite[],
    taskId: string,
    taskPath = ''
  ): Promise<void> {
    await ensureCheckpointSchema();
    const threadId = config.configurable?.thread_id as string;
    const checkpointNs = (config.configurable?.checkpoint_ns as string) || '';
    const checkpointId = config.configurable?.checkpoint_id as string;
    if (!threadId || !checkpointId) return;

    for (let i = 0; i < writes.length; i++) {
      const [channel, value] = writes[i];
      const mappedIdx = WRITES_IDX_MAP[channel];
      const idx = mappedIdx !== undefined ? mappedIdx : i;
      const [type, serializedVal] = await this.serde.dumpsTyped(value);

      await pool.query(
        `INSERT INTO ai_langgraph_writes
           (thread_id, checkpoint_ns, checkpoint_id, task_id, idx, channel, type, value, task_path)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
         DO UPDATE SET type = EXCLUDED.type, value = EXCLUDED.value, task_path = EXCLUDED.task_path`,
        [
          threadId,
          checkpointNs,
          checkpointId,
          taskId,
          idx,
          channel,
          type,
          Buffer.from(serializedVal),
          taskPath,
        ]
      );
    }
  }

  async deleteThread(threadId: string): Promise<void> {
    await ensureCheckpointSchema();
    await pool.query(`DELETE FROM ai_langgraph_writes WHERE thread_id = $1`, [threadId]);
    await pool.query(`DELETE FROM ai_langgraph_checkpoints WHERE thread_id = $1`, [threadId]);
  }
}

export const postgresCheckpointer = new PostgresCheckpointSaver();

