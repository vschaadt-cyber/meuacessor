import { Block } from "@/components/dashboard/Block";
import { needsToday } from "@/core/secretary/agenda";
import { todayLocal } from "@/core/budget/time";
import { useLifeItems } from "@/hooks/useSecretary";
import { ItemRow } from "./ItemRow";

const MAX = 4;

/** Para o Início: o que é de hoje, está atrasado ou espera resposta. Sem nada, não aparece. */
export function TodayCard() {
  const { data } = useLifeItems();
  const today = todayLocal();
  const items = needsToday(data ?? [], today);
  if (items.length === 0) return null;
  return (
    <Block title="Seu dia" to="/secretaria" action={items.length > MAX ? `Ver os ${items.length}` : "Abrir secretária"}>
      {items.slice(0, MAX).map((i) => (
        <ItemRow key={`${i.kind}:${i.id}`} item={i} today={today} />
      ))}
    </Block>
  );
}
