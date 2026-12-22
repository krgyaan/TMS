import { Queue } from "bullmq";
import * as dotenv from 'dotenv';
import { QUEUE_DEFINITIONS } from "./queue.constants";

dotenv.config();

const host = process.env.REDIS_HOST || '127.0.0.1';
const port = Number(process.env.REDIS_PORT || 6379);

async function inspect() {
    for (const def of QUEUE_DEFINITIONS) {
        console.log(`\n=== Queue: ${def.name} ===`);
        const q = new Queue(def.name, { connection: { host, port } });
        try {
            console.log("Waiting:", await q.getWaitingCount());
            console.log("Active:", await q.getActiveCount());
            console.log("Delayed:", await q.getDelayedCount());
            console.log("Failed:", await q.getFailedCount());
            console.log("Completed:", await q.getCompletedCount());
        } catch (error) {
            console.error(`Error inspecting queue ${def.name}:`, error);
        } finally {
            await q.close();
        }
    }

    process.exit(0);
}

inspect();
