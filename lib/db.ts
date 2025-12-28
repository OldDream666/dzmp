
import { Pool, PoolClient, QueryResultRow } from "pg";
import { getServerEnv } from "@/lib/env";

type CachedDbGlobals = {
  pool?: Pool;
  schemaReady?: Promise<void> | null;
  isSchemaInitialized?: boolean;
};

const globalRef = globalThis as typeof globalThis & { __dzmpDb?: CachedDbGlobals };

if (!globalRef.__dzmpDb) {
  globalRef.__dzmpDb = {
    schemaReady: null,
    isSchemaInitialized: false,
  };
}

const { DATABASE_URL } = getServerEnv();

const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_VERSION);

function shouldUseSSL(url: string) {
  return !url.includes("localhost") && !url.includes("127.0.0.1");
}

const pool =
  globalRef.__dzmpDb.pool ??
  new Pool({
    connectionString: DATABASE_URL,
    ssl: shouldUseSSL(DATABASE_URL) ? { rejectUnauthorized: false } : undefined,
    max: isServerless ? Number(process.env.DB_POOL_MAX ?? 10) : Number(process.env.DB_POOL_MAX ?? 50),
    min: isServerless ? Number(process.env.DB_POOL_MIN ?? 2) : Number(process.env.DB_POOL_MIN ?? 5),
    idleTimeoutMillis: Number(process.env.DB_POOL_IDLE ?? 60000),
    connectionTimeoutMillis: Number(process.env.DB_POOL_TIMEOUT ?? 10000),
    statement_timeout: Number(process.env.DB_STMT_TIMEOUT ?? 30000),
    allowExitOnIdle: isServerless ? true : false,
    maxUses: isServerless ? Number(process.env.DB_POOL_MAX_USES ?? 7500) : undefined,
    application_name: `dzmp_app_${process.env.NODE_ENV ?? "dev"}`,
  });

pool.on("connect", (client: PoolClient) => {
  try {
    client.query(`SET statement_timeout = ${Number(process.env.DB_STMT_TIMEOUT ?? 30000)}`);
    client.query(`SET idle_in_transaction_session_timeout = ${Number(process.env.DB_IDLE_TX_TIMEOUT ?? 60000)}`);
  } catch {
    // ignorable
  }
});

pool.on("error", (err: unknown) => {
  console.error("Unexpected pool error:", err);
});

pool.on("remove", () => {
  // client removed
});

globalRef.__dzmpDb.pool = pool;

let schemaReady = globalRef.__dzmpDb.schemaReady ?? null;
let isSchemaInitialized = globalRef.__dzmpDb.isSchemaInitialized ?? false;

const SCHEMA_VERSION = Number(process.env.DB_SCHEMA_VERSION ?? 1);

export async function ensureSchema() {
  if (isSchemaInitialized) return;

  if (!schemaReady) {
    schemaReady = (async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        // ensure schema_versions table exists and get current version
        await client.query(`
          CREATE TABLE IF NOT EXISTS schema_versions (
            version INTEGER PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
        `);

        const res = await client.query(`SELECT version FROM schema_versions ORDER BY version DESC LIMIT 1;`);
        const currentVersion = res.rows[0]?.version ?? 0;

        if (currentVersion < SCHEMA_VERSION) {
          // 原始 schema SQL（保持不变）
          await client.query(`
            CREATE TABLE IF NOT EXISTS tickets (
              id UUID PRIMARY KEY,
              student_name TEXT NOT NULL,
              student_number TEXT NOT NULL UNIQUE,
              status TEXT NOT NULL DEFAULT 'issued',
              qr_secret TEXT NOT NULL,
              issued_by TEXT,
              issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              checked_in_at TIMESTAMPTZ,
              checked_in_gate TEXT,
              checked_in_verifier TEXT
            );

            ALTER TABLE tickets DROP COLUMN IF EXISTS seat;

            CREATE SEQUENCE IF NOT EXISTS ticket_code_seq
              START 20260000
              MINVALUE 20260000
              MAXVALUE 20269999
              NO CYCLE;

            ALTER TABLE tickets
              ADD COLUMN IF NOT EXISTS ticket_code BIGINT UNIQUE;
            ALTER TABLE tickets
              ADD COLUMN IF NOT EXISTS checked_in_verifier TEXT;

            CREATE INDEX IF NOT EXISTS idx_tickets_ticket_code ON tickets(ticket_code);

            UPDATE tickets
              SET ticket_code = nextval('ticket_code_seq')
              WHERE ticket_code IS NULL;

            CREATE TABLE IF NOT EXISTS ticket_code_pool (
              code BIGINT PRIMARY KEY
            );

            CREATE OR REPLACE FUNCTION recycle_ticket_code() RETURNS trigger AS $$
            BEGIN
              IF OLD.ticket_code IS NULL THEN
                IF TG_OP = 'DELETE' THEN
                  RETURN OLD;
                ELSE
                  RETURN NEW;
                END IF;
              END IF;

              INSERT INTO ticket_code_pool(code)
              VALUES (OLD.ticket_code)
              ON CONFLICT DO NOTHING;

              IF TG_OP = 'DELETE' THEN
                RETURN OLD;
              ELSE
                RETURN NEW;
              END IF;
            END;
            $$ LANGUAGE plpgsql;

            DROP TRIGGER IF EXISTS recycle_ticket_code_on_update ON tickets;
            CREATE TRIGGER recycle_ticket_code_on_update
              BEFORE UPDATE OF ticket_code ON tickets
              FOR EACH ROW
              WHEN (OLD.ticket_code IS DISTINCT FROM NEW.ticket_code)
              EXECUTE FUNCTION recycle_ticket_code();

            DROP TRIGGER IF EXISTS recycle_ticket_code_on_delete ON tickets;
            CREATE TRIGGER recycle_ticket_code_on_delete
              BEFORE DELETE ON tickets
              FOR EACH ROW
              EXECUTE FUNCTION recycle_ticket_code();

            CREATE TABLE IF NOT EXISTS checkins (
              id UUID PRIMARY KEY,
              ticket_id UUID NOT NULL REFERENCES tickets(id),
              gate TEXT,
              verifier TEXT,
              scanned_payload TEXT,
              result TEXT NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );

            CREATE INDEX IF NOT EXISTS idx_tickets_student_number ON tickets(student_number);
            CREATE INDEX IF NOT EXISTS idx_checkins_ticket_id ON checkins(ticket_id);

            CREATE TABLE IF NOT EXISTS lottery_results (
              id UUID PRIMARY KEY,
              ticket_id UUID NOT NULL REFERENCES tickets(id),
              prize_label TEXT,
              operator TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );

            DROP INDEX IF EXISTS idx_lottery_ticket_id;
            CREATE INDEX IF NOT EXISTS idx_lottery_ticket_id ON lottery_results(ticket_id);
            CREATE INDEX IF NOT EXISTS idx_lottery_created_at ON lottery_results(created_at DESC);

            CREATE TABLE IF NOT EXISTS ticket_claimants (
              id UUID PRIMARY KEY,
              student_name TEXT NOT NULL,
              student_number TEXT NOT NULL UNIQUE,
              origin TEXT,
              metadata JSONB,
              imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              claimed_ticket_id UUID REFERENCES tickets(id),
              claimed_at TIMESTAMPTZ
            );

            CREATE INDEX IF NOT EXISTS idx_claimants_student_number ON ticket_claimants(student_number);
            ALTER TABLE ticket_claimants DROP CONSTRAINT IF EXISTS ticket_claimants_claimed_ticket_id_fkey;
            ALTER TABLE ticket_claimants
              ADD CONSTRAINT ticket_claimants_claimed_ticket_id_fkey
              FOREIGN KEY (claimed_ticket_id)
              REFERENCES tickets(id)
              ON DELETE SET NULL;
          `);

          await client.query(`INSERT INTO schema_versions (version) VALUES ($1) ON CONFLICT DO NOTHING;`, [SCHEMA_VERSION]);
        }

        await client.query("COMMIT");

        isSchemaInitialized = true;
        if (globalRef.__dzmpDb) globalRef.__dzmpDb.isSchemaInitialized = true;
      } catch (err) {
        await client.query("ROLLBACK");
        schemaReady = null;
        if (globalRef.__dzmpDb) globalRef.__dzmpDb.schemaReady = null;
        throw err;
      } finally {
        client.release();
      }
    })();

    if (globalRef.__dzmpDb) globalRef.__dzmpDb.schemaReady = schemaReady;
  }

  return schemaReady;
}

function isConnectionError(error: unknown): boolean {
  const e = (error as Record<string, unknown>) ?? {};
  const message = typeof e.message === "string" ? e.message : String(e ?? "");
  const code = typeof e.code === "string" ? e.code : undefined;
  return (
    message.includes("connection") ||
    message.includes("timeout") ||
    message.includes("terminated") ||
    code === "ECONNRESET" ||
    code === "ECONNREFUSED"
  );
}

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(
  queryText: string,
  params: unknown[] = [],
  options: { retryCount?: number; retryDelay?: number; timeout?: number } = {}
) {
  const { retryCount = Number(process.env.DB_QUERY_RETRY_COUNT ?? 3), retryDelay = Number(process.env.DB_QUERY_RETRY_DELAY ?? 1000), timeout = Number(process.env.DB_QUERY_TIMEOUT ?? 30000) } = options;

  // NOTE: schema must be applied via migration before runtime.
  // To apply schema run: `npm run migrate` in CI/deploy or locally.

  let lastError: unknown = null;

  for (let attempt = 0; attempt < retryCount; attempt++) {
    const client = await pool.connect();
    try {
      await client.query(`SET statement_timeout = ${timeout}`);
      const result = await client.query<T>({ text: queryText, values: params });
      return result;
    } catch (err: unknown) {
      lastError = err;
      if (isConnectionError(err) && attempt < retryCount - 1) {
        await new Promise((r) => setTimeout(r, retryDelay * (attempt + 1)));
        continue;
      }
      throw err;
    } finally {
      try {
        client.release();
      } catch {
        // ignore
      }
    }
  }

  throw lastError;
}

function isRetryableTransactionError(error: unknown): boolean {
  const retryableCodes = [
    "40001",
    "40P01",
    "08006",
    "08000",
    "08003",
    "08001",
  ];
  const e = (error as Record<string, unknown>) ?? {};
  const code = typeof e.code === "string" ? e.code : undefined;
  return retryableCodes.includes(code ?? "") || isConnectionError(error);
}

export async function withTransaction<T>(
  handler: (client: PoolClient) => Promise<T>,
  options: { isolationLevel?: string; retryCount?: number } = {}
) {
  const { isolationLevel = "READ COMMITTED", retryCount = Number(process.env.DB_TX_RETRY_COUNT ?? 3) } = options;

  let lastError: unknown = null;

  for (let attempt = 0; attempt < retryCount; attempt++) {
    const client = await pool.connect();
    try {
      await client.query(`SET TRANSACTION ISOLATION LEVEL ${isolationLevel}`);
      await client.query("BEGIN");
      const value = await handler(client);
      await client.query("COMMIT");
      return value;
    } catch (err: unknown) {
      lastError = err;
      try {
        await client.query("ROLLBACK");
      } catch (rbErr: unknown) {
        console.error("Rollback failed:", rbErr);
      }

      if (isRetryableTransactionError(err) && attempt < retryCount - 1) {
        await new Promise((r) => setTimeout(r, Math.pow(2, attempt) * 100));
        continue;
      }

      throw err;
    } finally {
      try {
        client.release();
      } catch {
        // ignore
      }
    }
  }

  throw lastError;
}

export function getPoolStats() {
  const p = pool as unknown as { totalCount?: number; idleCount?: number; waitingCount?: number; options?: { max?: number } };
  return {
    total: p.totalCount ?? 0,
    idle: p.idleCount ?? 0,
    waiting: p.waitingCount ?? 0,
    max: p.options?.max ?? null,
  };
}

if (typeof setInterval !== "undefined" && process.env.NODE_ENV === "development") {
  setInterval(() => {
    const s = getPoolStats();
    if (s.waiting > 0) console.warn("Pool waiting connections:", s);
  }, Number(process.env.DB_POOL_MONITOR_INTERVAL ?? 60000));
}

export async function closePool() {
  try {
    await pool.end();
    console.log("Database pool closed");
  } catch (err) {
    console.error("Error closing pool:", err);
  }
}

if (process.env.VERCEL) {
  process.on("beforeExit", closePool);
}

export { pool };
