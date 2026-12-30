/* ==========================================================================
   VADA RADAR — moderation helper

   Reads and edits the same SQLite file as server.js. Zero dependencies.

     bun moderate.js list                   List reviews (most reported first)
     bun moderate.js remove <id>            Delete a review and its reports
     bun moderate.js reports                List stall reports (most reported first)
     bun moderate.js clear-reports <id>     Delete stall reports for a stall
     bun moderate.js pins                   List community pins, good spots, reports
     bun moderate.js pin-reports            List pin reports with details
     bun moderate.js remove-pin <id>        Delete a pin, its votes and reports
     bun moderate.js clear-pin-reports <id> Delete pin reports for a pin

   Reports are stored in SQLite only. Nothing is emailed automatically, so run
   this tool on the server folder to see what came in.

   Use the same VADA_DB value you gave the server (default: vada-radar.sqlite,
   resolved from the current folder). Safe to run while the server is up.
   ========================================================================== */

import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir);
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

const STALL_NAMES = {};
try {
  const dataSource = await Bun.file(path.join(ROOT, "data.js")).text();
  const sandbox = {};
  new Function("window", dataSource)(sandbox);
  if (sandbox.VADA_DATA && Array.isArray(sandbox.VADA_DATA.stalls)) {
    for (const stall of sandbox.VADA_DATA.stalls) STALL_NAMES[stall.id] = stall.name;
  }
} catch (err) {
  /* Names are only for readable output; ids still work. */
}

function stallLabel(id) {
  return STALL_NAMES[id] ? `${STALL_NAMES[id]} (${id})` : id;
}

function shortTime(ts) {
  return new Date(ts).toISOString().slice(0, 16).replace("T", " ");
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
      console.log(
        `#${row.id}  reports: ${row.reports}  stall: ${row.stall_id}  updated: ${shortTime(row.updated_at)} UTC` +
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
} else if (command === "reports") {
  let rows = [];
  try {
    rows = db
      .query(
        `SELECT stall_id, reason, details, created_at
         FROM stall_reports
         ORDER BY created_at DESC, id DESC`
      )
      .all();
  } catch (err) {
    if (!/no such table/i.test(err.message || "")) throw err;
  }

  if (!rows.length) {
    console.log("No stall reports yet.");
  } else {
    const byStall = new Map();
    for (const row of rows) {
      if (!byStall.has(row.stall_id)) byStall.set(row.stall_id, []);
      byStall.get(row.stall_id).push(row);
    }
    const groups = [...byStall.entries()].sort(
      (a, b) => b[1].length - a[1].length || b[1][0].created_at - a[1][0].created_at
    );
    console.log(`${rows.length} stall report(s) across ${groups.length} stall(s):\n`);
    for (const [stallId, list] of groups) {
      console.log(`${stallLabel(stallId)}  reports: ${list.length}`);
      for (const row of list) {
        console.log(
          `  ${shortTime(row.created_at)} UTC · ${row.reason}` + (row.details ? ` · ${row.details}` : "")
        );
      }
      console.log("");
    }
  }
} else if (command === "clear-reports") {
  const stallId = process.argv[3];
  if (!stallId) {
    console.error("Usage: bun moderate.js clear-reports <stallId>");
    process.exitCode = 1;
  } else {
    let result = { changes: 0 };
    try {
      result = db.query("DELETE FROM stall_reports WHERE stall_id = ?").run(stallId);
    } catch (err) {
      if (!/no such table/i.test(err.message || "")) throw err;
    }
    if (result.changes) {
      console.log(`Cleared ${result.changes} report(s) for ${stallLabel(stallId)}.`);
    } else {
      console.log(`No stall reports for ${stallLabel(stallId)}.`);
    }
  }
} else if (command === "pins") {
  let rows = [];
  try {
    rows = db
      .query(
        `SELECT p.id, p.name, p.area, p.added_by, p.lat, p.lng, p.created_at,
                (SELECT COUNT(*) FROM community_pin_votes v WHERE v.pin_id = p.id) AS votes,
                (SELECT COUNT(*) FROM community_pin_reports r WHERE r.pin_id = p.id) AS reports
         FROM community_pins p
         ORDER BY votes DESC, p.created_at DESC`
      )
      .all();
  } catch (err) {
    if (!/no such table/i.test(err.message || "")) throw err;
  }
  if (!rows.length) {
    console.log("No community pins yet.");
  } else {
    console.log(`${rows.length} community pin(s):\n`);
    for (const row of rows) {
      console.log(
        `${row.name} (${row.id})  good spots: ${row.votes}  reports: ${row.reports}` +
          (row.reports ? "  <-- check pin-reports" : "")
      );
      console.log(
        `    area: ${row.area}` +
          (row.added_by ? `  by: ${row.added_by}` : "") +
          `  added: ${shortTime(row.created_at)} UTC  at ${Number(row.lat).toFixed(5)}, ${Number(row.lng).toFixed(5)}`
      );
    }
  }
} else if (command === "pin-reports") {
  let rows = [];
  const pinNames = {};
  try {
    rows = db
      .query("SELECT pin_id, reason, details, created_at FROM community_pin_reports ORDER BY created_at DESC, id DESC")
      .all();
    for (const row of db.query("SELECT id, name FROM community_pins").all()) pinNames[row.id] = row.name;
  } catch (err) {
    if (!/no such table/i.test(err.message || "")) throw err;
  }
  if (!rows.length) {
    console.log("No pin reports yet.");
  } else {
    const byPin = new Map();
    for (const row of rows) {
      if (!byPin.has(row.pin_id)) byPin.set(row.pin_id, []);
      byPin.get(row.pin_id).push(row);
    }
    const groups = [...byPin.entries()].sort(
      (a, b) => b[1].length - a[1].length || b[1][0].created_at - a[1][0].created_at
    );
    console.log(`${rows.length} pin report(s) across ${groups.length} pin(s):\n`);
    for (const [pinId, list] of groups) {
      const label = pinNames[pinId] ? `${pinNames[pinId]} (${pinId})` : pinId;
      console.log(`${label}  reports: ${list.length}`);
      for (const row of list) {
        console.log(
          `  ${shortTime(row.created_at)} UTC · ${row.reason}` + (row.details ? ` · ${row.details}` : "")
        );
      }
      console.log("");
    }
  }
} else if (command === "remove-pin") {
  const id = process.argv[3];
  if (!id) {
    console.error("Usage: bun moderate.js remove-pin <pinId>");
    process.exitCode = 1;
  } else {
    let result = { changes: 0 };
    try {
      db.query("DELETE FROM community_pin_votes WHERE pin_id = ?").run(id);
      db.query("DELETE FROM community_pin_reports WHERE pin_id = ?").run(id);
      result = db.query("DELETE FROM community_pins WHERE id = ?").run(id);
    } catch (err) {
      if (!/no such table/i.test(err.message || "")) throw err;
    }
    if (result.changes) {
      console.log(`Removed community pin ${id}.`);
    } else {
      console.error(`No community pin with id ${id}.`);
      process.exitCode = 1;
    }
  }
} else if (command === "clear-pin-reports") {
  const id = process.argv[3];
  if (!id) {
    console.error("Usage: bun moderate.js clear-pin-reports <pinId>");
    process.exitCode = 1;
  } else {
    let result = { changes: 0 };
    try {
      result = db.query("DELETE FROM community_pin_reports WHERE pin_id = ?").run(id);
    } catch (err) {
      if (!/no such table/i.test(err.message || "")) throw err;
    }
    if (result.changes) {
      console.log(`Cleared ${result.changes} report(s) for pin ${id}.`);
    } else {
      console.log(`No pin reports for ${id}.`);
    }
  }
} else {
  console.log(
    "Usage:\n" +
      "  bun moderate.js list                   List reviews with report counts\n" +
      "  bun moderate.js remove <id>            Delete a review and its reports\n" +
      "  bun moderate.js reports                List stall reports with details\n" +
      "  bun moderate.js clear-reports <id>     Delete stall reports for a stall\n" +
      "  bun moderate.js pins                   List community pins, good spots, reports\n" +
      "  bun moderate.js pin-reports            List pin reports with details\n" +
      "  bun moderate.js remove-pin <id>        Delete a pin, its votes and reports\n" +
      "  bun moderate.js clear-pin-reports <id> Delete pin reports for a pin"
  );
}

db.close();
