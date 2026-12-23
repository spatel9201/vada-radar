/* ==========================================================================
   VADA RADAR — moderation helper

   Reads and edits the same SQLite file as server.js. Zero dependencies.

     bun moderate.js list           List reviews (most reported first)
     bun moderate.js remove <id>    Delete a review and its reports

   Use the same VADA_DB value you gave the server (default: vada-radar.sqlite,
   resolved from the current folder). Safe to run while the server is up.
   ========================================================================== */

import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import path from "node:path";

const DB_ENV = process.env.VADA_DB || "vada-radar.sqlite";
if (DB_ENV === ":memory:") {
  console.error("VADA_DB is :memory: — there is no file to moderate. Set VADA_DB to the server's database file.");
  process.exit(1);
}
const DB_FILE = path.resolve(process.cwd(), DB_ENV);
if (!existsSync(DB_FILE)) {
  console.error(`No database file at ${DB_FILE}. Set VADA_DB to match the server.`);
  process.exit(1);
}

const db = new Database(DB_FILE);
const command = process.argv[2] || "help";

if (command === "list") {
  const rows = db
    .query(
      `SELECT r.id, r.stall_id, r.name, r.body, r.updated_at,
              COUNT(rp.voter_id) AS reports
       FROM reviews r
       LEFT JOIN review_reports rp ON rp.review_id = r.id
       GROUP BY r.id
       ORDER BY reports DESC, r.updated_at DESC`
    )
    .all();

  if (!rows.length) {
    console.log("No reviews yet.");
  } else {
    console.log(`${rows.length} review(s):\n`);
    for (const row of rows) {
      const when = new Date(row.updated_at).toISOString().slice(0, 16).replace("T", " ");
      console.log(
        `#${row.id}  reports: ${row.reports}  stall: ${row.stall_id}  updated: ${when} UTC` +
          (row.name ? `  by: ${row.name}` : "")
      );
      console.log(`    ${row.body}`);
      console.log("");
    }
  }
} else if (command === "remove") {
  const id = Number(process.argv[3]);
  if (!Number.isInteger(id) || id <= 0) {
    console.error("Usage: bun moderate.js remove <reviewId>");
    process.exitCode = 1;
  } else {
    db.query("DELETE FROM review_reports WHERE review_id = ?").run(id);
    const result = db.query("DELETE FROM reviews WHERE id = ?").run(id);
    if (result.changes) {
      console.log(`Removed review #${id}.`);
    } else {
      console.error(`No review with id #${id}.`);
      process.exitCode = 1;
    }
  }
} else {
  console.log(
    "Usage:\n" +
      "  bun moderate.js list           List reviews with report counts\n" +
      "  bun moderate.js remove <id>    Delete a review and its reports"
  );
}

db.close();
