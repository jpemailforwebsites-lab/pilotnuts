export const SCHEMA_VERSION = 1;
export const TABLES = [
  "fields",
  "blocks",
  "stock_items",
  "stock_movements",
  "lots",
  "applications",
  "soil_tests",
  "audit_log",
] as const;
export function migrationSql(from: number, to: number): string[] {
  if (from >= to) return [];
  const stmts: string[] = [];
  if (from < 1) {
    stmts.push(
      `CREATE TABLE IF NOT EXISTS fields (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS blocks (id TEXT PRIMARY KEY, field_id TEXT, data JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS stock_items (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS stock_movements (id TEXT PRIMARY KEY, product_id TEXT, data JSONB NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS lots (id TEXT PRIMARY KEY, product_id TEXT, data JSONB NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS applications (id TEXT PRIMARY KEY, data JSONB NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS soil_tests (id TEXT PRIMARY KEY, block_id TEXT, data JSONB NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS audit_log (id TEXT PRIMARY KEY, table_name TEXT, record_id TEXT, action TEXT, actor TEXT, at TIMESTAMPTZ DEFAULT now(), before JSONB, after JSONB)`,
    );
  }
  return stmts;
}
