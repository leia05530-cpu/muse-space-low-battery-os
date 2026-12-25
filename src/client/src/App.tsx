import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();
type State = ApiResponse<typeof api, "getState">;
type Commitment = State["commitments"][number];
type Dopamine = State["dopamine"][number];
type Category = Dopamine["category"];

function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return localDate(d);
}
function dateLabel(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  const week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()] ?? "";
  return `${d.getMonth() + 1}月${d.getDate()}日 ${week}`;
}

type Mode = { name: string; color: string; advice: string; promise: string; focus: number };
function modeFor(battery: number): Mode {
  if (battery <= 20) return {
    name: "充电模式", color: "#d64541", focus: 2,
    advice: "电量见底，今天的目标是保底和回血，不是产出。能推的都推，能睡就睡。",
    promise: "三件里只挑最保底的一件认真做，其余两件写小到不能再小。",
  };
  if (battery <= 50) return {
    name: "省电模式", color: "#e08a1e", focus: 5,
    advice: "电量偏低，关掉后台程序：少刷手机、少做决定，把电留给三件承诺。",
    promise: "三件都做，但每件只承诺最小第一步，做完第一步就算赢。",
  };
  if (battery <= 80) return {
    name: "正常模式", color: "#14967f", focus: 15,
    advice: "电量够用。按三件承诺推进，中间用多巴胺菜单的「前菜」换气。",
    promise: "三件照常推进，最难的那件放第一件。",
  };
  return {
    name: "高性能模式", color: "#2e9e4f", focus: 25,
    advice: "满电状态，适合攻坚：把一直拖着的大事放进今天的三件里。",
    promise: "三件里至少一件是高耗电的大事，趁电量足啃下来。",
  };
}

const TEMPLATES: Record<string, { title: string; step: string; cost: number }[]> = {
  low: [
    { title: "洗个热水澡", step: "打开热水，先冲一分钟", cost: 1 },
    { title: "吃一顿正经饭", step: "先喝一杯水，点好外卖或煮上饭", cost: 1 },
    { title: "回一条最要紧的消息", step: "打开对话框，只看那一条", cost: 2 },
    { title: "出门走十分钟", step: "穿上鞋，站到门口", cost: 2 },
    { title: "把桌面收拾出一个角", step: "只扔掉三样垃圾", cost: 1 },
  ],
  mid: [
    { title: "推进手头最重要的一件事", step: "打开文件，写下下一步要做什么", cost: 3 },
    { title: "运动半小时", step: "换上运动服，铺开垫子", cost: 3 },
    { title: "处理积压的杂事", step: "列出清单，先做最快的一件", cost: 2 },
    { title: "联系一个想联系的人", step: "打开聊天框，发一句问候", cost: 2 },
  ],
  high: [
    { title: "攻坚一直拖着的大事", step: "把大任务拆成三步，写在纸上", cost: 5 },
    { title: "完成一个完整作品/交付", step: "打开工程，先做最核心的部分", cost: 5 },
    { title: "深度学习一小时", step: "打开课程，只看第一节", cost: 4 },
    { title: "给家里来一次大扫除", step: "先清空一个房间的地面", cost: 4 },
  ],
};

const CATEGORIES: { key: Category; label: string; hint: string }[] = [
  { key: "starter", label: "前菜", hint: "5 分钟提神，快速回一格电" },
  { key: "main", label: "主菜", hint: "沉浸半小时，认真回血" },
  { key: "drink", label: "配菜", hint: "陪着无聊的活一起上" },
  { key: "dessert", label: "甜点", hint: "纯享受，不用有负罪感" },
];

const PRESETS: { title: string; category: Category; minutes: number; gain: number }[] = [
  { title: "听一首最爱的歌，跟着唱", category: "starter", minutes: 4, gain: 2 },
  { title: "到窗边晒五分钟太阳", category: "starter", minutes: 5, gain: 2 },
  { title: "冷水洗脸 + 拉伸肩颈", category: "starter", minutes: 3, gain: 1 },
  { title: "泡一杯好喝的，慢慢喝", category: "starter", minutes: 5, gain: 2 },
  { title: "出门散步一圈", category: "main", minutes: 30, gain: 4 },
  { title: "画画 / 涂鸦 / 做手工", category: "main", minutes: 30, gain: 4 },
  { title: "打一局游戏", category: "main", minutes: 25, gain: 3 },
  { title: "读一章喜欢的书", category: "main", minutes: 20, gain: 3 },
  { title: "放喜欢的播客陪着洗碗收拾", category: "drink", minutes: 15, gain: 2 },
  { title: "边听歌边整理桌面", category: "drink", minutes: 10, gain: 2 },
  { title: "点一杯奶茶/咖啡犒劳自己", category: "dessert", minutes: 10, gain: 3 },
  { title: "躺平刷二十分钟视频，到点就停", category: "dessert", minutes: 20, gain: 2 },
  { title: "吃一块巧克力，什么都不做", category: "dessert", minutes: 5, gain: 2 },
];

type TimerState = { label: string; total: number; remain: number; running: boolean; commitmentId: number | null };

export function App() {
  const today = localDate(new Date());
  const [date, setDate] = useState(today);
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["state", date], queryFn: () => api.getState({ date }) });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const [timer, setTimer] = useState<TimerState | null>(null);

  useEffect(() => {
    if (!timer?.running) return;
    const t = setInterval(() => {
      setTimer((prev) => {
        if (!prev || !prev.running) return prev;
        const remain = Math.max(0, prev.remain - 1);
        return { ...prev, remain, running: remain > 0 };
      });
    }, 1000);
    return () => clearInterval(t);
  }, [timer?.running]);

  const data = state.data;
  const battery = data?.checkin?.battery ?? null;
  const mode = modeFor(battery ?? 50);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-6xl px-4 pb-16">
        <div className="flex items-center justify-between gap-2 pt-4">
          <button type="button" aria-label="前一天" onClick={() => setDate(shiftDate(date, -1))}
            className="rounded-full bg-[var(--surface)] px-4 text-sm font-medium shadow-sm">← 前一天</button>
          <div className="text-center">
            <p className="text-base font-semibold">{date === today ? "今天" : dateLabel(date)}</p>
            {date !== today && (
              <button type="button" onClick={() => setDate(today)} className="text-xs text-[var(--dim)] underline">回到今天</button>
            )}
          </div>
          <button type="button" aria-label="后一天" onClick={() => setDate(shiftDate(date, 1))}
            className="rounded-full bg-[var(--surface)] px-4 text-sm font-medium shadow-sm">后一天 →</button>
        </div>

        {state.isPending && <p className="py-16 text-center text-sm text-[var(--dim)]">正在读电量…</p>}
        {state.error && <p className="py-16 text-center text-sm">没读出来，刷新再试。</p>}

        {data && (
          <>
            <div className="mt-4 grid gap-4 lg:grid-cols-5">
              <div className="lg:col-span-2">
                <BatteryPanel
                  key={`${date}-${data.checkin?.battery ?? "none"}`}
                  date={date}
                  initialBattery={data.checkin?.battery ?? 50}
                  initialNote={data.checkin?.note ?? ""}
                  saved={data.checkin !== null}
                  onSaved={invalidate}
                />
                <History history={data.history} current={date} onPick={setDate} />
              </div>
              <div className="lg:col-span-3">
                <Commitments
                  date={date}
                  items={data.commitments}
                  battery={battery}
                  mode={mode}
                  onChanged={invalidate}
                  onStartTimer={(label, minutes, commitmentId) =>
                    setTimer({ label, total: minutes * 60, remain: minutes * 60, running: true, commitmentId })}
                />
              </div>
            </div>
            <DopamineMenu
              items={data.dopamine}
              onChanged={invalidate}
              onStartTimer={(label, minutes) =>
                setTimer({ label, total: minutes * 60, remain: minutes * 60, running: true, commitmentId: null })}
            />
          </>
        )}
      </main>

      {timer && (
        <TimerOverlay
          timer={timer}
          onClose={() => setTimer(null)}
          onToggle={() => setTimer({ ...timer, running: !timer.running })}
          onReset={() => setTimer({ ...timer, remain: timer.total, running: false })}
          onDone={async () => {
            if (timer.commitmentId !== null) {
              await api.toggleCommitment({ id: timer.commitmentId, done: true }).catch(() => undefined);
              invalidate();
            }
            setTimer(null);
          }}
        />
      )}
    </div>
  );
}

function BatteryPanel(props: {
  date: string; initialBattery: number; initialNote: string; saved: boolean; onSaved: () => void;
}) {
  const [battery, setBattery] = useState(props.initialBattery);
  const [note, setNote] = useState(props.initialNote);
  const [msg, setMsg] = useState("");
  const mode = modeFor(battery);
  const save = useMutation({
    mutationFn: () => api.setBattery({ date: props.date, battery, note }),
    onSuccess: () => { setMsg("记下了。电量多少，今天就按多少过。"); props.onSaved(); },
    onError: () => setMsg("没存上，再点一次。"),
  });
  const dirty = battery !== props.initialBattery || note !== props.initialNote || !props.saved;

  return (
    <section aria-label="今日电量" className="rounded-[var(--radius)] bg-[var(--surface)] p-5 shadow-sm">
      <div className="flex items-end justify-between">
        <div>
          <p className="text-sm text-[var(--dim)]">现在电量</p>
          <p className="font-mono text-6xl font-bold leading-none" style={{ color: mode.color }}>
            {battery}<span className="text-3xl">%</span>
          </p>
        </div>
        <span className="rounded-full px-3 py-1 text-sm font-semibold text-white" style={{ background: mode.color }}>
          {mode.name}
        </span>
      </div>

      <div className="mt-4 flex gap-1" role="group" aria-label="点选电量格">
        {Array.from({ length: 10 }, (_, i) => {
          const filled = battery >= (i + 1) * 10 - 5;
          return (
            <button key={i} type="button" aria-label={`电量 ${(i + 1) * 10}%`}
              onClick={() => setBattery((i + 1) * 10)}
              className="h-9 min-w-0 flex-1 rounded-md px-0 transition-colors"
              style={{ background: filled ? mode.color : "var(--surface2)" }} />
          );
        })}
      </div>
      <input type="range" min={0} max={100} step={5} value={battery} aria-label="电量百分比"
        onChange={(e) => setBattery(Number(e.target.value))} className="mt-2 w-full accent-current" style={{ color: mode.color }} />
      <div className="flex justify-between font-mono text-xs text-[var(--dim)]"><span>0</span><span>50</span><span>100</span></div>

      <p className="mt-3 text-sm leading-relaxed">{mode.advice}</p>
      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{mode.promise}</p>

      <label className="mt-4 block text-sm font-medium" htmlFor="battery-note">一句话备注（可选）</label>
      <input id="battery-note" {...FIELDS.setBattery.note} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="比如：昨晚没睡好 / 刚运动完很精神"
        className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm" />
      <button type="button" disabled={save.isPending || !dirty} onClick={() => save.mutate()}
        className="mt-3 w-full rounded-xl py-3 text-base font-semibold text-white disabled:opacity-40"
        style={{ background: mode.color }}>
        {props.saved && !dirty ? "电量已记下" : "记下这个电量"}
      </button>
      {msg && <p role="status" className="mt-2 text-center text-sm text-[var(--dim)]">{msg}</p>}
    </section>
  );
}

function History(props: { history: State["history"]; current: string; onPick: (d: string) => void }) {
  if (props.history.length === 0) return null;
  return (
    <section aria-label="近两周电量" className="mt-4 rounded-[var(--radius)] bg-[var(--surface)] p-5 shadow-sm">
      <h2 className="text-base font-semibold">近两周电量</h2>
      <div className="mt-3 flex items-end gap-1.5">
        {props.history.map((h) => (
          <button key={h.date} type="button" onClick={() => props.onPick(h.date)}
            aria-label={`${dateLabel(h.date)} 电量 ${h.battery}% 完成 ${h.doneCount}/${h.totalCount}`}
            className="flex flex-1 flex-col items-center gap-1">
            <span className="font-mono text-[10px] text-[var(--dim)]">{h.battery}</span>
            <span className="w-full rounded-t" style={{
              height: `${Math.max(6, h.battery * 0.7)}px`,
              background: modeFor(h.battery).color,
              opacity: h.date === props.current ? 1 : 0.45,
            }} />
            <span className="text-[10px] text-[var(--dim)]">{h.date.slice(8)}日</span>
            <span className="text-[10px] text-[var(--dim)]">{h.totalCount > 0 ? `${h.doneCount}/${h.totalCount}` : "·"}</span>
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-[var(--dim)]">柱子是电量，下面的数字是三件承诺完成数。点任意一天可以回看或补记。</p>
    </section>
  );
}

function Commitments(props: {
  date: string; items: Commitment[]; battery: number | null; mode: Mode;
  onChanged: () => void; onStartTimer: (label: string, minutes: number, id: number) => void;
}) {
  const [title, setTitle] = useState("");
  const [step, setStep] = useState("");
  const [cost, setCost] = useState(2);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState<Commitment | null>(null);

  const add = useMutation({
    mutationFn: () => api.addCommitment({ date: props.date, title: title.trim(), firstStep: step.trim(), cost }),
    onSuccess: () => { setTitle(""); setStep(""); setCost(2); setErr(""); props.onChanged(); },
    onError: (e) => setErr(e instanceof Error ? e.message : "没存上，再试一次。"),
  });
  const toggle = useMutation({
    mutationFn: (c: Commitment) => api.toggleCommitment({ id: c.id, done: !c.done }),
    onSuccess: props.onChanged,
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteCommitment({ id }),
    onSuccess: props.onChanged,
  });

  const doneCount = props.items.filter((c) => c.done).length;
  const totalCost = props.items.reduce((s, c) => s + c.cost, 0);
  const tier = (props.battery ?? 50) <= 35 ? "low" : (props.battery ?? 50) <= 75 ? "mid" : "high";
  const templates = TEMPLATES[tier] ?? [];
  const overloaded = props.battery !== null && props.battery <= 35 && totalCost >= 8;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) { setErr("先写下这件事，哪怕只写两个字。"); return; }
    add.mutate();
  }

  return (
    <section aria-label="三件承诺" className="rounded-[var(--radius)] bg-[var(--surface)] p-5 shadow-sm">
      <div className="flex items-baseline justify-between">
        <h2 className="text-xl font-bold">今天只承诺三件</h2>
        <span className="font-mono text-sm text-[var(--dim)]">{doneCount}/3 已完成</span>
      </div>
      <p className="mt-1 text-sm text-[var(--dim)]">三件之外都算赠品。每件只承诺一个小到不可能失败的最小第一步。</p>
      {overloaded && (
        <p className="mt-3 rounded-xl bg-[var(--yellow-bg)] px-3 py-2 text-sm">
          ⚠️ 电量 {props.battery}% 却排了总耗电 {totalCost} 格的事，有点超载。把一件降级成保底版，或删掉一件，明天再说。
        </p>
      )}
      {doneCount === 3 && props.items.length === 3 && (
        <p className="mt-3 rounded-xl bg-[var(--yellow-bg)] px-3 py-2 text-sm font-medium">
          🎉 三件全完成，今天可以理直气壮地去点一份多巴胺甜点了。
        </p>
      )}

      <ul className="mt-4 space-y-3">
        {props.items.map((c, i) => (
          <li key={c.id} className="rounded-2xl border border-[var(--border)] p-4">
            {editing?.id === c.id ? (
              <EditCommitment item={editing} onCancel={() => setEditing(null)}
                onSaved={() => { setEditing(null); props.onChanged(); }} />
            ) : (
              <>
                <div className="flex items-start gap-3">
                  <button type="button" aria-label={c.done ? `取消完成 ${c.title}` : `完成 ${c.title}`}
                    onClick={() => toggle.mutate(c)}
                    className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-lg font-bold"
                    style={c.done
                      ? { background: props.mode.color, borderColor: props.mode.color, color: "#fff" }
                      : { borderColor: "var(--border)", color: "transparent" }}>
                    ✓
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={`text-base font-semibold ${c.done ? "text-[var(--dim)] line-through" : ""}`}>
                      <span className="mr-1 font-mono text-sm text-[var(--dim)]">{i + 1}.</span>{c.title}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--dim)]">
                      耗电 {"●".repeat(c.cost)}{"○".repeat(5 - c.cost)}
                    </p>
                  </div>
                  <button type="button" aria-label={`编辑 ${c.title}`} onClick={() => setEditing(c)}
                    className="rounded-lg px-2 text-sm text-[var(--dim)]">编辑</button>
                  <button type="button" aria-label={`删除 ${c.title}`} onClick={() => del.mutate(c.id)}
                    className="rounded-lg px-2 text-sm text-[var(--dim)]">删除</button>
                </div>
                {c.firstStep && !c.done && (
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-[var(--bg)] px-3 py-2.5">
                    <p className="text-sm"><span className="font-semibold" style={{ color: props.mode.color }}>最小第一步：</span>{c.firstStep}</p>
                    <button type="button" aria-label={`开始第一步计时 ${c.title}`}
                      onClick={() => props.onStartTimer(c.firstStep, props.mode.focus, c.id)}
                      className="shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold text-white"
                      style={{ background: props.mode.color }}>
                      只做 {props.mode.focus} 分钟
                    </button>
                  </div>
                )}
              </>
            )}
          </li>
        ))}
        {Array.from({ length: 3 - props.items.length }, (_, i) => (
          <li key={`empty-${i}`} className="rounded-2xl border border-dashed border-[var(--border)] px-4 py-3 text-sm text-[var(--dim)]">
            第 {props.items.length + i + 1} 件还没定 —— 空着也行，低电量日少承诺一件也是策略。
          </li>
        ))}
      </ul>

      {props.items.length < 3 && (
        <form onSubmit={submit} className="mt-5 border-t border-[var(--border)] pt-4">
          <h3 className="text-base font-semibold">加一件承诺</h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {templates.map((t) => (
              <button key={t.title} type="button" aria-label={`用模板 ${t.title}`}
                onClick={() => { setTitle(t.title); setStep(t.step); setCost(t.cost); setErr(""); }}
                className="rounded-full bg-[var(--surface2)] px-3 py-1.5 text-xs">
                {t.title}
              </button>
            ))}
          </div>
          <label className="mt-3 block text-sm font-medium" htmlFor="commit-title">这件事是</label>
          <input id="commit-title" {...FIELDS.addCommitment.title} value={title}
            onChange={(e) => setTitle(e.target.value)} placeholder="比如：把报告写完"
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5" />
          <label className="mt-3 block text-sm font-medium" htmlFor="commit-step">最小第一步（小到不可能失败）</label>
          <input id="commit-step" {...FIELDS.addCommitment.firstStep} value={step}
            onChange={(e) => setStep(e.target.value)} placeholder="比如：打开文档，写下标题"
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5" />
          <div className="mt-3 flex items-center gap-2">
            <span className="text-sm font-medium">预计耗电</span>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" aria-label={`耗电 ${n} 格`} aria-pressed={cost === n}
                onClick={() => setCost(n)}
                className="h-9 w-9 rounded-full text-sm font-bold"
                style={cost >= n
                  ? { background: props.mode.color, color: "#fff" }
                  : { background: "var(--surface2)", color: "var(--dim)" }}>
                {n}
              </button>
            ))}
          </div>
          {err && <p role="alert" className="mt-2 text-sm text-red-600">{err}</p>}
          <button type="submit" disabled={add.isPending}
            className="mt-3 w-full rounded-xl py-3 text-base font-semibold text-white disabled:opacity-40"
            style={{ background: props.mode.color }}>
            就承诺这一件
          </button>
        </form>
      )}
    </section>
  );
}

function EditCommitment(props: { item: Commitment; onCancel: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(props.item.title);
  const [step, setStep] = useState(props.item.firstStep);
  const [cost, setCost] = useState(props.item.cost);
  const [err, setErr] = useState("");
  const save = useMutation({
    mutationFn: () => api.updateCommitment({ id: props.item.id, title: title.trim(), firstStep: step.trim(), cost }),
    onSuccess: props.onSaved,
    onError: () => setErr("没存上，再试一次。"),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!title.trim()) { setErr("标题不能为空。"); return; } save.mutate(); }}>
      <label className="block text-sm font-medium" htmlFor={`edit-title-${props.item.id}`}>这件事是</label>
      <input id={`edit-title-${props.item.id}`} {...FIELDS.updateCommitment.title} value={title} onChange={(e) => setTitle(e.target.value)}
        className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5" />
      <label className="mt-2 block text-sm font-medium" htmlFor={`edit-step-${props.item.id}`}>最小第一步</label>
      <input id={`edit-step-${props.item.id}`} {...FIELDS.updateCommitment.firstStep} value={step} onChange={(e) => setStep(e.target.value)}
        className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5" />
      <div className="mt-2 flex items-center gap-2">
        <span className="text-sm">耗电</span>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" aria-label={`编辑耗电 ${n} 格`} onClick={() => setCost(n)}
            className="h-9 w-9 rounded-full text-sm font-bold"
            style={cost >= n ? { background: "var(--accent)", color: "#fff" } : { background: "var(--surface2)", color: "var(--dim)" }}>
            {n}
          </button>
        ))}
      </div>
      {err && <p role="alert" className="mt-1 text-sm text-red-600">{err}</p>}
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={save.isPending} className="flex-1 rounded-xl bg-[var(--accent)] py-2.5 font-semibold text-white">保存</button>
        <button type="button" onClick={props.onCancel} className="flex-1 rounded-xl bg-[var(--surface2)] py-2.5">取消</button>
      </div>
    </form>
  );
}

function DopamineMenu(props: {
  items: Dopamine[]; onChanged: () => void; onStartTimer: (label: string, minutes: number) => void;
}) {
  const [cat, setCat] = useState<Category | "all">("all");
  const [maxMinutes, setMaxMinutes] = useState<number | null>(null);
  const [picked, setPicked] = useState<string>("");
  const [title, setTitle] = useState("");
  const [newCat, setNewCat] = useState<Category>("starter");
  const [minutes, setMinutes] = useState(5);
  const [gain, setGain] = useState(2);
  const [err, setErr] = useState("");

  const add = useMutation({
    mutationFn: (v: { title: string; category: Category; minutes: number; gain: number }) => api.addDopamine(v),
    onSuccess: () => { setTitle(""); setErr(""); props.onChanged(); },
    onError: () => setErr("没存上，再试一次。"),
  });
  const del = useMutation({ mutationFn: (id: number) => api.deleteDopamine({ id }), onSuccess: props.onChanged });
  const use = useMutation({ mutationFn: (id: number) => api.useDopamine({ id }), onSuccess: props.onChanged });

  const filtered = useMemo(() => props.items.filter((d) =>
    (cat === "all" || d.category === cat) && (maxMinutes === null || d.minutes <= maxMinutes),
  ), [props.items, cat, maxMinutes]);

  const presetTitles = new Set(props.items.map((d) => d.title));
  const availablePresets = PRESETS.filter((p) => !presetTitles.has(p.title) && (cat === "all" || p.category === cat));

  function blindBox() {
    const pool = filtered.length > 0 ? filtered : props.items;
    if (pool.length === 0) {
      const p = PRESETS[Math.floor(Math.random() * PRESETS.length)];
      if (p) setPicked(`菜单还是空的，先尝这个灵感：${p.title}（约 ${p.minutes} 分钟）`);
      return;
    }
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) {
      setPicked(`🎲 抽中了：${pick.title}（约 ${pick.minutes} 分钟，回电 ${pick.gain} 格）`);
      use.mutate(pick.id);
    }
  }

  return (
    <section aria-label="多巴胺菜单" className="mt-4 rounded-[var(--radius)] bg-[var(--surface)] p-5 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold">多巴胺菜单</h2>
        <button type="button" onClick={blindBox}
          className="rounded-full bg-[var(--yellow-bg)] px-4 py-2 text-sm font-semibold text-[var(--yellow)]">
          🎲 不想选，盲盒抽一份
        </button>
      </div>
      <p className="mt-1 text-sm text-[var(--dim)]">提前写好回血选项，低电量时不用动脑想「干点什么好」，照菜单点就行。</p>
      {picked && <p role="status" className="mt-3 rounded-xl bg-[var(--yellow-bg)] px-3 py-2.5 text-sm font-medium">{picked}</p>}

      <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="菜单分类">
        <button type="button" aria-pressed={cat === "all"} onClick={() => setCat("all")}
          className="rounded-full px-3.5 py-2 text-sm font-medium"
          style={cat === "all" ? { background: "var(--text)", color: "var(--bg)" } : { background: "var(--surface2)" }}>
          全部
        </button>
        {CATEGORIES.map((c) => (
          <button key={c.key} type="button" aria-pressed={cat === c.key} onClick={() => setCat(c.key)}
            title={c.hint}
            className="rounded-full px-3.5 py-2 text-sm font-medium"
            style={cat === c.key ? { background: "var(--text)", color: "var(--bg)" } : { background: "var(--surface2)" }}>
            {c.label}
          </button>
        ))}
        <span className="mx-1 self-center text-[var(--border)]">|</span>
        {[{ label: "只有 5 分钟", v: 5 }, { label: "15 分钟内", v: 15 }, { label: "时间不限", v: null }].map((o) => (
          <button key={o.label} type="button" aria-pressed={maxMinutes === o.v} onClick={() => setMaxMinutes(o.v)}
            className="rounded-full px-3.5 py-2 text-sm"
            style={maxMinutes === o.v ? { background: "var(--yellow-bg)", color: "var(--yellow)", fontWeight: 600 } : { background: "var(--surface2)" }}>
            {o.label}
          </button>
        ))}
      </div>
      {cat !== "all" && (
        <p className="mt-2 text-xs text-[var(--dim)]">{CATEGORIES.find((c) => c.key === cat)?.hint}</p>
      )}

      {filtered.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-[var(--border)] px-4 py-5 text-center text-sm text-[var(--dim)]">
          {props.items.length === 0
            ? "菜单还是空的。从下面的灵感里点几样加进来，或写下你自己的回血方式。"
            : "这个筛选下没有菜，换个分类或放宽时间看看。"}
        </p>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((d) => (
            <li key={d.id} className="flex flex-col rounded-2xl border border-[var(--border)] p-4">
              <p className="font-semibold leading-snug">{d.title}</p>
              <p className="mt-1 text-xs text-[var(--dim)]">
                {CATEGORIES.find((c) => c.key === d.category)?.label} · 约 {d.minutes} 分钟 · 回电 {"⚡".repeat(d.gain)}
                {d.uses > 0 ? ` · 点过 ${d.uses} 次` : ""}
              </p>
              <div className="mt-3 flex gap-2 pt-1 mt-auto">
                <button type="button" aria-label={`来一份 ${d.title}`}
                  onClick={() => { use.mutate(d.id); props.onStartTimer(d.title, d.minutes); }}
                  className="flex-1 rounded-xl bg-[var(--yellow-bg)] py-2.5 text-sm font-semibold text-[var(--yellow)]">
                  来一份 · 计时 {d.minutes} 分钟
                </button>
                <button type="button" aria-label={`删除菜单项 ${d.title}`} onClick={() => del.mutate(d.id)}
                  className="rounded-xl bg-[var(--surface2)] px-3 text-sm text-[var(--dim)]">删</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {availablePresets.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-[var(--dim)]">灵感（点一下加进我的菜单）</h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {availablePresets.map((p) => (
              <button key={p.title} type="button" aria-label={`添加灵感 ${p.title}`}
                disabled={add.isPending}
                onClick={() => add.mutate(p)}
                className="rounded-full border border-dashed border-[var(--border)] px-3 py-1.5 text-xs">
                + {p.title}
              </button>
            ))}
          </div>
        </div>
      )}

      <form className="mt-5 border-t border-[var(--border)] pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) { setErr("先写下这一项，比如「去楼下买杯冰美式」。"); return; }
          add.mutate({ title: title.trim(), category: newCat, minutes, gain });
        }}>
        <h3 className="text-base font-semibold">加一道自己的菜</h3>
        <label className="mt-2 block text-sm font-medium" htmlFor="dopa-title">这一项是</label>
        <input id="dopa-title" {...FIELDS.addDopamine.title} value={title}
          onChange={(e) => setTitle(e.target.value)} placeholder="比如：撸猫十分钟"
          className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5" />
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div>
            <label className="block text-sm font-medium" htmlFor="dopa-cat">分类</label>
            <select id="dopa-cat" value={newCat} onChange={(e) => setNewCat(e.target.value as Category)}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2 py-2.5">
              {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium" htmlFor="dopa-min">分钟</label>
            <input id="dopa-min" {...FIELDS.addDopamine.minutes} value={minutes}
              onChange={(e) => setMinutes(Math.max(1, Number(e.target.value) || 1))}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5" />
          </div>
          <div>
            <label className="block text-sm font-medium" htmlFor="dopa-gain">回电格数</label>
            <select id="dopa-gain" value={gain} onChange={(e) => setGain(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2 py-2.5">
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{"⚡".repeat(n)}</option>)}
            </select>
          </div>
        </div>
        {err && <p role="alert" className="mt-2 text-sm text-red-600">{err}</p>}
        <button type="submit" disabled={add.isPending}
          className="mt-3 w-full rounded-xl bg-[var(--text)] py-3 font-semibold text-[var(--bg)] disabled:opacity-40">
          加进菜单
        </button>
      </form>
    </section>
  );
}

function TimerOverlay(props: {
  timer: TimerState; onClose: () => void; onToggle: () => void; onReset: () => void; onDone: () => void;
}) {
  const { timer } = props;
  const mm = String(Math.floor(timer.remain / 60)).padStart(2, "0");
  const ss = String(timer.remain % 60).padStart(2, "0");
  const pct = timer.total > 0 ? (timer.remain / timer.total) * 100 : 0;
  const finished = timer.remain === 0;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 pb-safe sm:items-center" role="dialog" aria-label="计时器">
      <div className="w-full max-w-sm rounded-3xl bg-[var(--surface)] p-6 text-center shadow-xl">
        <p className="text-sm text-[var(--dim)]">{finished ? "时间到 🎉" : "只做这一件事"}</p>
        <p className="mt-1 text-lg font-semibold leading-snug">{timer.label}</p>
        <p className="mt-3 font-mono text-6xl font-bold">{mm}:{ss}</p>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[var(--surface2)]">
          <div className="h-full rounded-full bg-[var(--accent)] transition-all duration-1000" style={{ width: `${pct}%` }} />
        </div>
        {finished && (
          <p className="mt-3 text-sm text-[var(--dim)]">
            {timer.commitmentId !== null ? "第一步做完了。想继续就继续，不想继续也已经赢了。" : "回血完毕，电量应该涨了一格。"}
          </p>
        )}
        <div className="mt-5 flex gap-2">
          {!finished && (
            <button type="button" onClick={props.onToggle}
              className="flex-1 rounded-xl bg-[var(--accent)] py-3 font-semibold text-white">
              {timer.running ? "暂停" : "继续"}
            </button>
          )}
          <button type="button" onClick={props.onReset} className="flex-1 rounded-xl bg-[var(--surface2)] py-3">重来</button>
          {timer.commitmentId !== null ? (
            <button type="button" onClick={props.onDone} className="flex-1 rounded-xl bg-[var(--text)] py-3 font-semibold text-[var(--bg)]">
              这件完成了
            </button>
          ) : (
            <button type="button" onClick={props.onClose} className="flex-1 rounded-xl bg-[var(--text)] py-3 font-semibold text-[var(--bg)]">
              关闭
            </button>
          )}
        </div>
        {timer.commitmentId !== null && (
          <button type="button" onClick={props.onClose} className="mt-2 w-full py-2 text-sm text-[var(--dim)]">
            先不标记完成，关掉计时
          </button>
        )}
      </div>
    </div>
  );
}
