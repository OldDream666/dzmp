
import { Pool, PoolClient, QueryResultRow } from "pg";
import { getServerEnv } from "@/lib/env";

type CachedDbGlobals = {
  pool?: Pool;
};

const globalRef = globalThis as typeof globalThis & { __dzmpDb: CachedDbGlobals };

globalRef.__dzmpDb ??= {};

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
      // 隔离级别必须在 BEGIN 之后设置，放在事务外只会得到一条 WARNING 而不生效
      await client.query("BEGIN");
      await client.query(`SET TRANSACTION ISOLATION LEVEL ${isolationLevel}`);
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
