// PLA-I83-4: a second process writing a domain event with the rows it explains, for test/domain-events.test.ts.
//   domain-events-writer.ts <database url> <run id> <project id>
// Opens one transaction: moves the run to running (the trigger writes run.started), inserts a machine_state row and
// emits change.approved naming it, then exits 137 before the commit. Prints "ACK" only if it ever committed.
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../../src/db/schema.js";
import { emitDomainEvent } from "../../src/store/domain-events.js";

const [url, runId, projectId] = process.argv.slice(2);
const client = new pg.Client({ connectionString: url });
await client.connect();
const db = drizzle(client, { schema });
await db.transaction(async (tx) => {
  await tx.execute(`update agent_runs set status = 'running', started_at = now() where id = '${runId}'`);
  await tx.insert(schema.machineState).values({ key: "domain.died", value: { n: 1 } });
  await emitDomainEvent(tx, { type: "change.approved", projectId: projectId!, payload: { row: "domain.died" } });
  process.exit(137);
});
console.log("ACK");
await client.end();
