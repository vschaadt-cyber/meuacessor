import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ClipboardPaste, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CategorySelect } from "@/components/ledger/CategorySelect";
import { todayLocal } from "@/core/budget/time";
import { ENTITIES, ENTITY_IDS } from "@/core/entities";
import { fmtBRL } from "@/core/format";
import type { EntityId } from "@/core/ledger/types";
import type { Payment } from "@/core/receipts/match";
import { parseAccessKey } from "@/core/receipts/nfce";
import { parseOfficialText } from "@/core/receipts/official";
import { saveReceipt } from "@/functions/receipts.functions";
import type { PreparedReceipt } from "@/server/receipt-read.server";

// 16px no celular: menor que isso o iPhone dá zoom ao tocar no campo.
const INPUT =
  "h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-base sm:text-sm";

const DONE: Record<string, string> = {
  ligada: "Notinha ligada ao lançamento do banco",
  lancada_em_dinheiro: "Gasto em dinheiro lançado",
  escolher_lancamento: "Notinha salva. Escolha o lançamento na lista",
  esperando_o_banco:
    "Notinha salva. Ela se liga sozinha quando o banco mandar o lançamento",
  ja_registrada: "Esta notinha já estava registrada",
};

/** "1.234,56" ou "1234.56" */
function parseMoney(s: string): number {
  const t = s.trim();
  return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
}

export function ReceiptForm({
  data,
  onClose,
  onSaved,
}: {
  data: PreparedReceipt;
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveFn = useServerFn(saveReceipt);
  const [merchant, setMerchant] = useState(data.merchant ?? "");
  // O QR code traz o mês da nota, não o dia: só sugere hoje se for deste mês.
  const known = data.key ? parseAccessKey(data.key) : null;
  const month = known?.month ?? null;
  const [date, setDate] = useState(
    data.issued_on ??
      (!month || todayLocal().startsWith(month) ? todayLocal() : ""),
  );
  const [items, setItems] = useState(data.items);
  const [key, setKey] = useState(data.key);
  const [pasting, setPasting] = useState(false);
  const [total, setTotal] = useState(
    data.total ? data.total.toFixed(2).replace(".", ",") : "",
  );
  const [payment, setPayment] = useState<Payment | "">(data.payment ?? "");
  const [category, setCategory] = useState(data.category ?? "");
  const [entity, setEntity] = useState(data.entity ?? "");

  function fill(text: string): boolean {
    const r = parseOfficialText(text);
    if (!r) {
      toast.error("Esse texto não parece ser da nota. Copie a página inteira.");
      return false;
    }
    if (
      known &&
      ((r.key && r.key !== known.key) || (r.cnpj && r.cnpj !== known.cnpj))
    ) {
      toast.error("O texto copiado é de outra nota.");
      return false;
    }
    if (r.merchant && !merchant) setMerchant(r.merchant);
    if (r.total) setTotal(r.total.toFixed(2).replace(".", ","));
    if (r.payment) setPayment(r.payment);
    if (r.issued_on) setDate(r.issued_on);
    if (r.key) setKey(r.key);
    if (r.items.length) setItems(r.items);
    setPasting(false);
    toast.success("Dados da nota preenchidos");
    return true;
  }

  async function paste() {
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      /* sem permissão: cola no campo */
    }
    if (!text.trim() || !fill(text)) setPasting(true);
  }

  const value = parseMoney(total);
  const valid =
    merchant.trim() &&
    date &&
    value > 0 &&
    payment &&
    (payment !== "dinheiro" || category);

  const save = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          key,
          merchant: merchant.trim(),
          issued_on: date,
          total: value,
          payment: payment as Payment,
          category: category || null,
          entity: (entity || null) as EntityId | null,
          items,
        },
      }),
    onSuccess: (r) => {
      toast.success(DONE[r.status]);
      onSaved();
      onClose();
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : "Falha ao salvar"),
  });

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Conferir notinha</DialogTitle>
          <DialogDescription>
            {data.message ?? "Confira os dados antes de salvar."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !save.isPending) save.mutate();
          }}
        >
          {data.officialUrl && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-600">
                Para não digitar: abra a nota, toque em “Informações da Nota”,
                copie o texto da página e volte para colar.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button asChild variant="outline" size="sm">
                  <a href={data.officialUrl} target="_blank" rel="noreferrer">
                    <ExternalLink className="mr-1.5 h-4 w-4" /> Abrir nota
                  </a>
                </Button>
                <Button type="button" size="sm" onClick={() => void paste()}>
                  <ClipboardPaste className="mr-1.5 h-4 w-4" /> Colar dados
                </Button>
              </div>
              {pasting && (
                <textarea
                  aria-label="Cole aqui o texto da nota"
                  placeholder="Cole aqui o texto da nota"
                  rows={3}
                  className={`${INPUT} h-auto py-2`}
                  onPaste={(e) => {
                    e.preventDefault();
                    fill(e.clipboardData.getData("text"));
                  }}
                />
              )}
            </div>
          )}
          <Field label="Loja">
            <input
              value={merchant}
              maxLength={100}
              onChange={(e) => setMerchant(e.target.value)}
              className={INPUT}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Total pago">
              <input
                value={total}
                inputMode="decimal"
                placeholder="0,00"
                onChange={(e) => setTotal(e.target.value)}
                className={INPUT}
              />
            </Field>
            <Field label="Data">
              <input
                type="date"
                value={date}
                max={todayLocal()}
                onChange={(e) => setDate(e.target.value)}
                className={`${INPUT} block appearance-none text-left`}
              />
              {!date && month && (
                <span className="block text-xs text-amber-700">
                  Nota de {month.slice(5)}/{month.slice(0, 4)}: escolha o dia
                </span>
              )}
            </Field>
          </div>
          <Field label="Pagamento">
            <select
              value={payment}
              onChange={(e) => setPayment(e.target.value as Payment)}
              className={INPUT}
            >
              <option value="">Escolha</option>
              <option value="credito">Cartão de crédito</option>
              <option value="debito">Cartão de débito</option>
              <option value="pix">Pix</option>
              <option value="dinheiro">Dinheiro</option>
              <option value="outro">Outro</option>
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Categoria">
              <CategorySelect
                value={category}
                onChange={setCategory}
                placeholder="A do lançamento"
                allowEmpty
                className={INPUT}
              />
            </Field>
            <Field label="Entidade">
              <select
                value={entity}
                onChange={(e) => setEntity(e.target.value)}
                className={INPUT}
              >
                <option value="">A do lançamento</option>
                {ENTITY_IDS.map((id) => (
                  <option key={id} value={id}>
                    {ENTITIES[id].label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {items.length > 0 && (
            <ul className="space-y-1 rounded-lg bg-slate-50 p-3">
              {items.map((i, n) => (
                <li key={n} className="flex justify-between gap-3 text-xs">
                  <span className="text-slate-700">{i.descricao}</span>
                  <span className="shrink-0 tabular-nums">
                    {fmtBRL(i.valor)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button type="submit" disabled={!valid || save.isPending}>
              {save.isPending ? "Salvando…" : "Salvar notinha"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block min-w-0 space-y-1">
      <span className="text-xs font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}
