import { Queue } from "bullmq";
import * as dotenv from 'dotenv';
import { QUEUE_DEFINITIONS } from "./queue.constants";

dotenv.config();

const host = process.env.REDIS_HOST || '127.0.0.1';
const port = Number(process.env.REDIS_PORT || 6379);

async function forceClean() {
    for (const def of QUEUE_DEFINITIONS) {
        console.log(`Force cleaning queue: ${def.name}...`);
        const q = new Queue(def.name, { connection: { host, port } });
        try {
            // Never clean active jobs: doing so can cause double-processing.
            await q.drain(true); // waiting + delayed
            await q.clean(0, 1000, "completed");
            await q.clean(0, 1000, "failed");
            console.log(`🔥 Queue "${def.name}" drained (waiting/delayed/completed/failed)`);
        } catch (error) {
            console.error(`Error force cleaning queue ${def.name}:`, error);
        } finally {
            await q.close();
        }
    }
    process.exit(0);
}

forceClean();
