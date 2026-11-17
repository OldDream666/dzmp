/* eslint-disable @typescript-eslint/no-require-imports */
const { Pool } = require("pg");
const fs = require("fs");
const path = require("path");

// 并发执行迁移时用同一把会话级 advisory lock 串行化，避免重复应用
const MIGRATION_LOCK_KEY = 20261231;

async function run() {
  const DATABASE_URL = process.env.DATABASE_URL;
  if (!DATABASE_URL) {
    console.error("DATABASE_URL 未设置。请通过环境变量或 .env 提供数据库连接串。");
    process.exit(2);
  }

  const migrationsDir = path.join(__dirname, "..", "migrations");
  const files = fs
    .readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();

  if (!files.length) {
    console.error("migrations 目录下没有任何 .sql 文件");
    process.exit(2);
  }

  const pool = new Pool({ connectionString: DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_KEY]);

    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_versions (
          version INTEGER PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      const applied = await client.query("SELECT version FROM schema_versions");
      const appliedVersions = new Set(applied.rows.map((row) => row.version));

      for (const file of files) {
        const matched = /^(\d+)/.exec(file);
        const version = matched ? Number(matched[1]) : NaN;
        if (!Number.isInteger(version) || version <= 0) {
          throw new Error(`无法从文件名解析版本号: ${file}`);
        }

        if (appliedVersions.has(version)) {
          console.log(`skip  ${file}`);
          continue;
        }

        console.log(`apply ${file}`);
        const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
        await client.query("BEGIN");
        try {
          await client.query(sql);
          await client.query(
            "INSERT INTO schema_versions (version) VALUES ($1) ON CONFLICT DO NOTHING",
            [version]
          );
          await client.query("COMMIT");
          appliedVersions.add(version);
        } catch (err) {
          await client.query("ROLLBACK");
          throw new Error(`迁移 ${file} 执行失败：${err.message}`);
        }
      }

      console.log("数据库 schema 已是最新");
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]).catch(() => {});
    }
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
