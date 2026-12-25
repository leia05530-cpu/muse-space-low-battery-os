import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { asc, desc, eq, sql } from "drizzle-orm";
import * as schema from "./schema";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const category = z.enum(["starter", "main", "dessert", "drink"]);

const commitmentOut = z.object({
  id: z.number(), date: z.string(), title: z.string(), firstStep: z.string(),
  cost: z.number(), done: z.boolean(),
});
const dopamineOut = z.object({
  id: z.number(), title: z.string(), category, minutes: z.number(), gain: z.number(), uses: z.number(),
});

export const Actions = {
  getState: defineAction({
    description: "读取某天的电量、三件承诺、多巴胺菜单和近两周记录。",
    request: z.object({ date: dateStr }),
    response: z.object({
      checkin: z.object({ battery: z.number(), note: z.string() }).nullable(),
      commitments: z.array(commitmentOut),
      dopamine: z.array(dopamineOut),
      history: z.array(z.object({ date: z.string(), battery: z.number(), doneCount: z.number(), totalCount: z.number() })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [checkin] = await db.select().from(schema.checkins).where(eq(schema.checkins.date, args.date)).limit(1);
      const commitments = await db.select().from(schema.commitments)
        .where(eq(schema.commitments.date, args.date)).orderBy(asc(schema.commitments.id));
      const dopamine = await db.select().from(schema.dopamineItems).orderBy(asc(schema.dopamineItems.id));
      const past = await db.select().from(schema.checkins).orderBy(desc(schema.checkins.date)).limit(14);
      const allCommitments = await db.select().from(schema.commitments).orderBy(desc(schema.commitments.date)).limit(200);
      return {
        checkin: checkin ? { battery: checkin.battery, note: checkin.note } : null,
        commitments: commitments.map((c) => ({ id: c.id, date: c.date, title: c.title, firstStep: c.firstStep, cost: c.cost, done: c.done === 1 })),
        dopamine: dopamine.map((d) => ({ id: d.id, title: d.title, category: d.category, minutes: d.minutes, gain: d.gain, uses: d.uses })),
        history: past.map((p) => {
          const day = allCommitments.filter((c) => c.date === p.date);
          return { date: p.date, battery: p.battery, doneCount: day.filter((c) => c.done === 1).length, totalCount: day.length };
        }).reverse(),
      };
    },
  }),

  setBattery: defineAction({
    description: "记录或更新某天的电量百分比和一句话备注。",
    request: z.object({ date: dateStr, battery: z.number().int().min(0).max(100), note: z.string().trim().max(120).default("") }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.checkins).where(eq(schema.checkins.date, args.date)).limit(1);
      if (existing) {
        await db.update(schema.checkins).set({ battery: args.battery, note: args.note, updatedAt: new Date() }).where(eq(schema.checkins.id, existing.id));
      } else {
        await db.insert(schema.checkins).values({ date: args.date, battery: args.battery, note: args.note });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addCommitment: defineAction({
    description: "给某天加一件承诺，每天最多三件，含最小第一步和耗电档位。",
    request: z.object({
      date: dateStr,
      title: z.string().trim().min(1, "先写下这件事").max(80),
      firstStep: z.string().trim().max(80).default(""),
      cost: z.number().int().min(1).max(5).default(2),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.commitments).where(eq(schema.commitments.date, args.date));
      if (existing.length >= 3) throw new Error("今天已经有三件了。先做完一件，或删掉一件再换。");
      const [row] = await db.insert(schema.commitments)
        .values({ date: args.date, title: args.title, firstStep: args.firstStep, cost: args.cost }).returning();
      if (!row) throw new Error("没存上，再试一次。");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateCommitment: defineAction({
    description: "修改一件承诺的标题、最小第一步或耗电档位。",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1, "标题不能为空").max(80),
      firstStep: z.string().trim().max(80).default(""),
      cost: z.number().int().min(1).max(5),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.update(schema.commitments)
        .set({ title: args.title, firstStep: args.firstStep, cost: args.cost })
        .where(eq(schema.commitments.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  toggleCommitment: defineAction({
    description: "把一件承诺标记为完成或取消完成。",
    request: z.object({ id: z.number().int().positive(), done: z.boolean() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.update(schema.commitments).set({ done: args.done ? 1 : 0 }).where(eq(schema.commitments.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteCommitment: defineAction({
    description: "删除一件承诺，腾出今天的一个名额。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.commitments).where(eq(schema.commitments.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addDopamine: defineAction({
    description: "往多巴胺菜单加一项，含分类、时长和回电档位。",
    request: z.object({
      title: z.string().trim().min(1, "先写下这一项").max(60),
      category,
      minutes: z.number().int().min(1).max(480).default(5),
      gain: z.number().int().min(1).max(5).default(2),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.dopamineItems)
        .values({ title: args.title, category: args.category, minutes: args.minutes, gain: args.gain }).returning();
      if (!row) throw new Error("没存上，再试一次。");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteDopamine: defineAction({
    description: "从多巴胺菜单删掉一项。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.dopamineItems).where(eq(schema.dopamineItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  useDopamine: defineAction({
    description: "记一次多巴胺菜单的使用。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.update(schema.dopamineItems)
        .set({ uses: sql`${schema.dopamineItems.uses} + 1` })
        .where(eq(schema.dopamineItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
