import { migration, vWorkflowId, type WorkflowId } from '@dev-marzahn/convex-workflow-migrations';
import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';

import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { internalMutation, type MutationCtx, mutation, query } from './_generated/server';
import { workflow } from './workflow';

const IMPORT_DELAY_MS = 60_000;

export const run = workflow.define({
  args: { grabId: v.id('grabs') },
  migrations: [
    migration('notify-after-grab', () => {
      throw new Error('this release shipped before its migration was written');
    }),
  ],
  handler: async (step, { grabId }): Promise<void> => {
    await step.runMutation(internal.pipeline.grab, { grabId });
    await step.runMutation(internal.pipeline.notify, { grabId });
    await step.awaitEvent({ name: 'downloadDone' });
    await step.runMutation(internal.pipeline.importFiles, { grabId }, { runAfter: IMPORT_DELAY_MS });
    await step.runMutation(internal.pipeline.prepare, { grabId });
    await step.runMutation(internal.pipeline.publish, { grabId });
  },
});

async function log(ctx: MutationCtx, grabId: Id<'grabs'>, name: string): Promise<null> {
  const grab = await ctx.db.get('grabs', grabId);
  if (!grab) throw new Error(`Grab ${grabId} not found`);
  await ctx.db.patch('grabs', grabId, { log: [...grab.log, name] });
  return null;
}

const step = (name: string) => internalMutation({ args: { grabId: v.id('grabs') }, returns: v.null(), handler: (ctx, { grabId }) => log(ctx, grabId, name) });
export const grab = step('grab');
export const notify = internalMutation({
  args: { grabId: v.id('grabs') },
  returns: v.object({ at: v.union(v.number(), v.null()) }),
  handler: async (ctx, { grabId }): Promise<{ at: number | null }> => {
    await log(ctx, grabId, 'notify');
    return { at: Date.now() };
  },
});
export const importFiles = step('import');
export const prepare = step('prepare');
export const publish = step('publish');

export const startGrab = mutation({
  args: { title: v.string() },
  returns: v.object({ grabId: v.id('grabs'), workflowId: vWorkflowId }),
  handler: async (ctx, { title }): Promise<{ grabId: Id<'grabs'>; workflowId: WorkflowId }> => {
    const grabId = await ctx.db.insert('grabs', { title, log: [] });
    const workflowId = await workflow.start(ctx, internal.pipeline.run, { grabId });
    await ctx.db.patch('grabs', grabId, { workflowId });
    return { grabId, workflowId };
  },
});

export const downloadDone = mutation({
  args: { workflowId: vWorkflowId },
  returns: v.null(),
  handler: async (ctx, { workflowId }) => {
    await workflow.sendEvent(ctx, { workflowId, name: 'downloadDone' });
    return null;
  },
});

export const status = query({
  args: { grabId: v.id('grabs') },
  returns: v.object({ log: v.array(v.string()), status: v.string(), error: v.optional(v.string()) }),
  handler: async (ctx, { grabId }) => {
    const grab = await ctx.db.get('grabs', grabId);
    if (!grab?.workflowId) throw new Error(`Grab ${grabId} has no workflow`);
    const status = await workflow.status(ctx, grab.workflowId);
    return { log: grab.log, status: status.type, ...(status.type === 'failed' ? { error: status.error } : {}) };
  },
});

export const pausedRuns = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: v.object({
    page: v.array(v.object({ workflowId: vWorkflowId, reason: v.string(), attempts: v.number() })),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, { paginationOpts: { cursor, numItems } }) => {
    const { page, isDone, continueCursor } = await workflow.paused(ctx, { workflow: 'pipeline:run', cursor, numItems });
    return { page: page.map(({ workflowId, reason, attempts }) => ({ workflowId, reason, attempts })), isDone, continueCursor };
  },
});

export const alerts = query({
  args: { workflowId: vWorkflowId },
  returns: v.array(v.string()),
  handler: async (ctx, { workflowId }) => {
    const recorded = await ctx.db
      .query('alerts')
      .withIndex('workflowId', (q) => q.eq('workflowId', workflowId))
      .collect();
    return recorded.map((alert) => alert.reason);
  },
});
