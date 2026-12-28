export type ReconcileTask = { name: string; run: () => Promise<unknown> };

// Each recovery path runs even if another provider or database operation fails.
export async function runIndependentTasks(tasks: ReconcileTask[]): Promise<{
  results: Record<string, unknown>; failed: string[];
}> {
  const settled = await Promise.allSettled(tasks.map((task) => task.run()));
  const results: Record<string, unknown> = {};
  const failed: string[] = [];
  settled.forEach((result, index) => {
    const name = tasks[index].name;
    if (result.status === "fulfilled") results[name] = result.value;
    else failed.push(name);
  });
  return { results, failed };
}
