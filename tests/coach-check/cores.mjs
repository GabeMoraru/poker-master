// Shares a check's work between the machine's cores: each runs the same file, and takes the next item when it is free.
import {availableParallelism} from 'node:os';
import process from 'node:process';
import {isMainThread, parentPort, Worker} from 'node:worker_threads';

/** `check(item)` for every item, its results in the items' order. Call it once, at the top level of the script `file`
    (its import.meta.url): in the workers it never returns, so only the main thread goes on to report. */
export async function onEveryCore(file, items, check) {
  if (!isMainThread) {
    parentPort.on('message', (index) => parentPort.postMessage({index, result: check(items[index])}));
    parentPort.postMessage(null);
    return new Promise(() => {});
  }
  const results = [];
  let next = 0;
  await Promise.all(
    Array.from(
      {length: Math.min(availableParallelism(), items.length)},
      () =>
        new Promise((done, fail) => {
          const worker = new Worker(new URL(file), {argv: process.argv.slice(2)});
          worker.on('error', fail);
          worker.on('exit', done);
          worker.on('message', (finished) => {
            if (finished) results[finished.index] = finished.result;
            if (next < items.length) worker.postMessage(next++);
            else worker.terminate();
          });
        }),
    ),
  );
  return results;
}
