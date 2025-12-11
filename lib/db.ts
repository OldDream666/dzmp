
import { Pool, PoolClient, QueryResultRow } from "pg";
import { getServerEnv } from "@/lib/env";

type CachedDbGlobals = {
  pool?: Pool;
  schemaReady?: Promise<void> | null;
};

const globalRef = globalThis as typeof globalThis & { __dzmpDb?: CachedDbGlobals };

if (!globalRef.__dzmpDb) {
  globalRef.__dzmpDb = {};
}

const { DATABASE_URL } = getServerEnv();

const pool =
  globalRef.__dzmpDb.pool ??
  new Pool({
    connectionString: DATABASE_URL,
    ssl: shouldUseSSL(DATABASE_URL) ? { rejectUnauthorized: false } : undefined,
    max: Number(process.env.DB_POOL_MAX ?? 10),
    idleTimeoutMillis: Number(process.env.DB_POOL_IDLE ?? 20_000),
    connectionTimeoutMillis: Number(process.env.DB_POOL_TIMEOUT ?? 8_000),
  });

globalRef.__dzmpDb.pool = pool;

let schemaReady = globalRef.__dzmpDb.schemaReady ?? null;

function shouldUseSSL(url: string) {
  return !url.includes("localhost") && !url.includes("127.0.0.1");
}

export async function ensureSchema() {
  if (!schemaReady) {
    schemaReady = pool
      .query(`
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
      `)
      .then(() => undefined);
    if (globalRef.__dzmpDb) {
      globalRef.__dzmpDb.schemaReady = schemaReady;
    }
  }

  return schemaReady;
}

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(queryText: string, params: unknown[] = []) {
  await ensureSchema();
  return pool.query<T>(queryText, params);
}

export async function withTransaction<T>(handler: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const value = await handler(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
