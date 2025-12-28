import { NextResponse } from 'next/server';
import { pool, getPoolStats } from '@/lib/db';

export async function GET() {
  try {
    // 简单测试查询
    const client = await pool.connect();
    try {
      const res = await client.query('SELECT 1 as ok');
      const stats = getPoolStats();
      return NextResponse.json({ ok: true, pool: stats, testQuery: res.rows[0] });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Debug db-status error:', err);
    return NextResponse.json({ ok: false, error: String(err) }, { status: 500 });
  }
}
