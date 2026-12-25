// js/analyzers/worker.js
import { runTask } from './tasks.js';

self.onmessage = ({ data }) => {
    try {
        const result = runTask(data.task, data.payload, ratio => self.postMessage({ type: 'progress', ratio }));
        self.postMessage({ type: 'done', result });
    } catch (err) {
        self.postMessage({ type: 'error', message: String(err?.message || err) });
    }
};
