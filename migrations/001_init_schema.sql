-- 初始化 schema_versions 表 + 初始 schema

CREATE TABLE IF NOT EXISTS schema_versions (
  version INTEGER PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- tickets 表与相关对象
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
