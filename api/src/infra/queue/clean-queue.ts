import { Queue } from "bullmq";
import * as dotenv from 'dotenv';
import { QUEUE_DEFINITIONS } from "./queue.constants";

dotenv.config();

const host = process.env.REDIS_HOST || '127.0.0.1';
const port = Number(process.env.REDIS_PORT || 6379);

async function clean() {
    for (const def of QUEUE_DEFINITIONS) {
        console.log(`Cleaning queue: ${def.name}...`);
        const q = new Queue(def.name, { connection: { host, port } });
        try {
            await q.drain(); // removes waiting & delayed
            await q.clean(0, 1000, "completed");
            await q.clean(0, 1000, "failed");
            console.log(`✅ Queue "${def.name}" cleaned`);
        } catch (error) {
            console.error(`Error cleaning queue ${def.name}:`, error);
        } finally {
            await q.close();
        }
    }
    process.exit(0);
}

clean();
