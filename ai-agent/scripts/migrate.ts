import { Pool } from "pg";
import { readFileSync } from "fs";
import { resolve } from "path";

async function migrate() {
  const sql = readFileSync(resolve(__dirname, "../../infra/init.sql"), "utf-8");
  const url = process.env.DATABASE_URL;

  if (!url) {
    console.error("DATABASE_URL environment variable is required.");
    process.exit(1);
  }

  const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 10000 });

  try {
    await pool.query(sql);
    console.log("Migration succeeded!");
  } catch (err) {
    console.error("Migration failed:", (err as Error).message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

migrate();
