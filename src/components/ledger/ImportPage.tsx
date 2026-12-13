import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileText, Landmark, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, Money, SectionTitle } from "./Money";
import { useLedger } from "@/hooks/useLedger";
import { displayAccountName } from "@/core/ledger/cash";
import { analyzeStatement } from "@/functions/analyze.functions";
import { importCardBill } from "@/functions/import.functions";
import { syncBank } from "@/functions/bank.functions";
import { classifyPending } from "@/functions/ai.functions";

type Extracted = {
  transactions: Array<{
    date: string;
    cleanName: string;
    rawText: string;
    amount: number;
    category: string;
    installmentCurrent: number | null;
    installmentTotal: number | null;
  }>;
  issuer: string;
  invoiceTotal: number;
  dueDate?: string;
  referenceMonth: string;
};

async function toBase64(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    binary += String.fromCharCode(...Array.from(buf.subarray(i, i + chunk)));
  }
  return btoa(binary);
}

export function ImportPage() {
  const qc = useQueryClient();
  const { data } = useLedger();
  const analyzeFn = useServerFn(analyzeStatement);
  const importFn = useServerFn(importCardBill);
  const sync = useServerFn(syncBank);
  const classifyPendingFn = useServerFn(classifyPending);

  const cards = useMemo(() => data.accounts.filter((a) => a.kind === "card"), [data.accounts]);
  const [accountId, setAccountId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Extracted | null>(null);
  const [dueDate, setDueDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [classifying, setClassifying] = useState(false);

  const onAnalyze = async () => {
    if (!file || !accountId) return;
    setBusy(true);
    try {
      const base64 = await toBase64(file);
      const res = (await analyzeFn({
        data: { filename: file.name, mime: file.type || "application/pdf", base64 },
      })) as Extracted;
      if (!res.transactions.length) {
        toast.error("Não consegui ler lançamentos nesse arquivo");
      }
      setPreview(res);
      setDueDate(res.dueDate ?? `${res.referenceMonth}-10`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao ler o arquivo");
    } finally {
      setBusy(false);
    }
  };

  const confirm = useMutation({
    mutationFn: () =>
      importFn({
        data: {
          account_id: accountId,
          due_date: dueDate,
          total: preview?.invoiceTotal ?? 0,
          items: (preview?.transactions ?? []).map((t) => ({
            date: t.date,
            description: t.cleanName,
            raw: t.rawText || null,
            amount: t.amount,
            category: t.category || "outros",
            installment_number: t.installmentCurrent,
            total_installments: t.installmentTotal,
          })),
        },
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["ledger"] });
      qc.invalidateQueries({ queryKey: ["month-bills"] });
      toast.success(`Fatura importada: ${r.inserted} lançamentos em ${r.referenceMonth}`);
      setPreview(null);
      setFile(null);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao importar"),
  });

  const onSync = async () => {
    setSyncing(true);
    try {
      const counts = await sync({ data: { refresh: true } });
      qc.invalidateQueries({ queryKey: ["ledger"] });
      toast.success(`Sincronizado: ${counts.accounts} contas, ${counts.transactions} lançamentos, ${counts.bills} faturas`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao sincronizar");
    } finally {
      setSyncing(false);
    }
  };

  const onClassify = async () => {
    setClassifying(true);
    try {
      const r = await classifyPendingFn({ data: { limit: 40 } });
      qc.invalidateQueries({ queryKey: ["ledger"] });
      toast.success(`Classificados ${r.done} lançamentos`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao classificar");
    } finally {
      setClassifying(false);
    }
  };

  const total = (preview?.transactions ?? []).reduce((s, t) => s + t.amount, 0);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100">
              <Landmark className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Bancos conectados</h3>
              <p className="text-xs text-slate-500">Traga contas, lançamentos e faturas direto dos bancos</p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" onClick={onClassify} disabled={classifying}>
              {classifying ? "Classificando…" : "Classificar pendentes"}
            </Button>
            <Button onClick={onSync} disabled={syncing}>
              <RefreshCw className={syncing ? "mr-2 h-4 w-4 animate-spin" : "mr-2 h-4 w-4"} />
              {syncing ? "Sincronizando…" : "Sincronizar agora"}
            </Button>
          </div>
        </div>
      </Card>

      <Card className="space-y-3">
        <SectionTitle title="Importar fatura em PDF" hint="Para cartões que não vêm pelo banco conectado" />
        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-600">Cartão</span>
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm"
          >
            <option value="">Escolha o cartão</option>
            {cards.map((c) => (
              <option key={c.id} value={c.id}>
                {displayAccountName(c.name)}
              </option>
            ))}
          </select>
        </label>

        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 px-4 py-6 text-sm text-slate-600 hover:border-indigo-300 hover:bg-indigo-50/40">
          <Upload className="h-5 w-5 text-slate-400" />
          <span>{file ? file.name : "Escolher arquivo PDF, CSV ou OFX"}</span>
          <input
            type="file"
            accept=".pdf,.csv,.ofx,.txt"
            className="hidden"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setPreview(null);
            }}
          />
        </label>

        <Button onClick={onAnalyze} disabled={!file || !accountId || busy}>
          <FileText className="mr-2 h-4 w-4" />
          {busy ? "Lendo o arquivo…" : "Ler fatura"}
        </Button>
      </Card>

      {preview && (
        <Card className="space-y-3">
          <SectionTitle title="Confira antes de importar" hint={preview.issuer} />
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-600">Vencimento</span>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </label>
            <div>
              <p className="text-xs text-slate-500">Total da fatura</p>
              <p className="text-lg font-semibold">
                <Money value={preview.invoiceTotal} />
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Soma dos lançamentos</p>
              <p className="text-lg font-semibold">
                <Money value={total} />
              </p>
              <p className="text-[11px] text-slate-400">{preview.transactions.length} compras</p>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-100">
            <table className="w-full text-sm">
              <tbody>
                {preview.transactions.map((t, i) => (
                  <tr key={i} className="border-t border-slate-100 first:border-t-0">
                    <td className="px-3 py-1.5 text-slate-500">{t.date.slice(8, 10)}/{t.date.slice(5, 7)}</td>
                    <td className="px-3 py-1.5">{t.cleanName}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      <Money value={-t.amount} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex gap-2">
            <Button onClick={() => confirm.mutate()} disabled={confirm.isPending || !dueDate}>
              {confirm.isPending ? "Importando…" : "Confirmar importação"}
            </Button>
            <Button variant="outline" onClick={() => setPreview(null)}>
              Cancelar
            </Button>
          </div>
          <p className="text-[11px] text-slate-400">
            Importar de novo o mesmo cartão e mês substitui os lançamentos dessa fatura, sem duplicar.
          </p>
        </Card>
      )}
    </div>
  );
}
