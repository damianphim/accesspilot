import { parentPort } from 'node:worker_threads';
import { audit } from './core/linter';

parentPort!.on('message', async ({ text, language, settings }) => {
    try {
        parentPort!.postMessage({ issues: await audit(text, language, settings) });
    } catch (error) {
        parentPort!.postMessage({ error: String(error) });
    }
});
