import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { LifeArea, LifeItem, LifeKind } from "@/core/secretary/agenda";
import { todayLocal } from "@/core/budget/time";
import { useLifeMutations } from "@/hooks/useSecretary";
import { cn } from "@/lib/utils";

const KIND_OPTIONS: [LifeKind, string][] = [
  ["pendencia", "Pendência"],
  ["compromisso", "Compromisso"],
  ["recado", "Recado"],
];
const AREA_OPTIONS: [LifeArea, string][] = [
  ["pessoal", "Pessoal"],
  ["trabalho", "Trabalho"],
];

/** Criar ou editar. Monte só enquanto estiver aberto. */
export function ItemDialog({
  item,
  area: initialArea = "pessoal",
  onClose,
}: {
  item?: LifeItem;
  area?: LifeArea;
  onClose: () => void;
}) {
  const { save } = useLifeMutations();
  const [kind, setKind] = useState<LifeKind>(
    item && item.kind !== "lembrete" ? item.kind : "pendencia",
  );
  const [title, setTitle] = useState(item?.title ?? "");
  const [date, setDate] = useState(item?.due_on ?? "");
  const [time, setTime] = useState(item?.due_time ?? "");
  const [person, setPerson] = useState(item?.person ?? "");
  const [detail, setDetail] = useState(item?.detail ?? "");
  const [area, setArea] = useState<LifeArea>(item?.area ?? initialArea);

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(
      {
        id: item?.id,
        fields: {
          kind,
          title: title.trim(),
          detail: detail.trim(),
          person: person.trim(),
          area,
          due_on: date || null,
          due_time: (date && time) || null,
        },
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        // Toque fora não apaga o que foi digitado; o X e o Esc fecham.
        onInteractOutside={(e) => e.preventDefault()}
        className="max-h-[92dvh] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>
            {item ? "Editar anotação" : "Nova anotação"}
          </DialogTitle>
          <DialogDescription>
            {kind === "compromisso"
              ? "Algo com dia marcado."
              : kind === "recado"
                ? "Alguém que espera uma resposta sua."
                : "Algo que você precisa fazer."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <Choice
            label="Tipo"
            options={KIND_OPTIONS}
            value={kind}
            onChange={setKind}
          />
          <div className="space-y-1">
            <Label htmlFor="life-title">O que é</Label>
            <Input
              id="life-title"
              required
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="h-11"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="life-date">
                {kind === "compromisso" ? "Dia" : "Dia (opcional)"}
              </Label>
              <Input
                id="life-date"
                type="date"
                min={kind === "compromisso" ? todayLocal() : undefined}
                max="2099-12-31"
                required={kind === "compromisso"}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-11 min-w-0"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="life-time">Hora (opcional)</Label>
              <Input
                id="life-time"
                type="time"
                disabled={!date}
                value={date ? time : ""}
                onChange={(e) => setTime(e.target.value)}
                className="h-11 min-w-0"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="life-person">Com quem (opcional)</Label>
            <Input
              id="life-person"
              maxLength={80}
              value={person}
              onChange={(e) => setPerson(e.target.value)}
              className="h-11"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="life-detail">Detalhe (opcional)</Label>
            <Textarea
              id="life-detail"
              maxLength={500}
              rows={2}
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              className="text-base md:text-sm"
            />
          </div>
          <Choice
            label="Área"
            options={AREA_OPTIONS}
            value={area}
            onChange={setArea}
          />
          <Button
            type="submit"
            className="h-11 w-full"
            disabled={save.isPending || !title.trim()}
          >
            {save.isPending ? "Salvando…" : "Salvar"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: [T, string][];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex gap-1 rounded-xl bg-slate-100 p-1"
    >
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={cn(
            "h-10 flex-1 rounded-lg text-xs font-medium transition",
            value === key
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
