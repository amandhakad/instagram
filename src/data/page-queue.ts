/** Finish the current page operation, then take writes before waiting scrolls. */
export function pageQueue() {
  type Task = { write: boolean; run(): Promise<void>; cancel(): void };
  const pages = new Map<string, Task[]>();

  async function drain(context: string, tasks: Task[]) {
    while (tasks.length) {
      await tasks[0].run();
      tasks.shift();
    }
    pages.delete(context);
  }

  function schedule<T>(context: string, write: boolean, run: () => Promise<T>, cancelled: T): Promise<T> {
    return new Promise(resolve => {
      const task: Task = {
        write, cancel: () => resolve(cancelled),
        async run() {
          try { resolve(await run()); } catch { resolve(cancelled); }
        },
      };
      const tasks = pages.get(context);
      if (!tasks) {
        pages.set(context, [task]);
        void drain(context, pages.get(context)!);
      } else if (tasks.length >= 64) task.cancel();
      else {
        const before = write ? tasks.findIndex((other, i) => i > 0 && !other.write) : -1;
        tasks.splice(before < 0 ? tasks.length : before, 0, task);
      }
    });
  }

  return {
    schedule,
    // Only drain releases a context. New tasks queue behind the running head.
    clear() {
      for (const tasks of pages.values()) for (const task of tasks.splice(1)) task.cancel();
    },
  };
}
