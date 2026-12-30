import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { Glance, WidgetFrame } from "./widget-kit";

function todayStr(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

export function Widget() {
  const date = todayStr();
  const dash = useQuery({
    queryKey: ["dashboard", date],
    queryFn: () => api.getDashboard({ date }),
  });
  const data = dash.data;
  const totals = data?.totals;

  return (
    <WidgetFrame>
      {dash.isPending ? (
        <Glance label="今日摄入" value="…" caption="正在读取记录" />
      ) : !data || data.meals.length === 0 ? (
        <Glance label="今日摄入" value="0 kcal" caption="今天还没记录" />
      ) : (
        <Glance
          label={data.target.kcal != null ? "今日剩余预算" : "今日已摄入"}
          value={data.target.kcal != null
            ? `${Math.round(data.target.kcal - (totals?.kcal ?? 0))} kcal`
            : `${Math.round(totals?.kcal ?? 0)} kcal`}
          caption={data.target.kcal != null
            ? `摄入${Math.round(totals?.kcal ?? 0)} · 蛋白${Math.round(totals?.protein ?? 0)}g`
            : `蛋白${Math.round(totals?.protein ?? 0)}${data.target.proteinMin != null ? `/${Math.round(data.target.proteinMin)}` : ""}g`}
          rows={data.meals.map((m) => ({
            id: String(m.id),
            title: m.mealType,
            detail: `${Math.round(m.kcal)} kcal`,
          }))}
          bars={data.days.map((d) => ({
            label: d.date === date ? "今天" : `${Number(d.date.slice(8, 10))}日`,
            value: Math.round(d.kcal),
          }))}
        />
      )}
    </WidgetFrame>
  );
}
