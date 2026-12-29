const mysql = require("mysql2/promise");
const { readFileSync } = require("node:fs");
const path = require("node:path");

async function main() {
  const migration = "030_client_extras_and_coverage_team";
  const sql = readFileSync(path.join(__dirname, "../database/migrations", migration + ".sql"), "utf8");
  const db = await mysql.createConnection({
    host: "127.0.0.1", port: 3306, database: "next_vasilismoumkas",
    user: "root", password: "", charset: "utf8mb4", multipleStatements: true
  });
  try {
    await db.query("SELECT id FROM clients LIMIT 0");
    await db.query("SELECT migration_key,details FROM app_migrations LIMIT 0");
    await db.query("SELECT revision FROM client_publications LIMIT 0");
    const [existing] = await db.query("SHOW TABLES");
    const tables = new Set(existing.map(row => Object.values(row)[0]));
    if (!tables.has("client_extra_services")) {
      await db.query(sql);
      console.log("Applied local migration 030.");
    }
    await db.query("SELECT client_id,quantity,unit_price,vat_rate,price_includes_vat,status,created_by,updated_by FROM client_extra_services LIMIT 0");
    console.log("PASS - Local extras prerequisite available.");
  } finally {
    await db.end();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
