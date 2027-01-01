import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Camera, ChevronDown, ScanLine, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ledger/Money";
import { fmtBRL } from "@/core/format";
import { displayAccountName } from "@/core/ledger/cash";
import {
  deleteReceipt,
  linkReceiptEntry,
  listReceipts,
  prepareReceipt,
  receiptPhotoEnabled,
  type ReceiptView,
} from "@/functions/receipts.functions";
import type { PreparedReceipt } from "@/server/receipt-read.server";
import { QrScanner } from "./QrScanner";
import { ReceiptForm } from "./ReceiptForm";

const PAYMENT_LABEL: Record<string, string> = {
  credito: "Crédito",
  debito: "Débito",
  pix: "Pix",
  dinheiro: "Dinheiro",
  outro: "Outro",
};

const fmtDate = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR");

export function ReceiptsPage() {
  const qc = useQueryClient();
  const listFn = useServerFn(listReceipts);
  const q = useQuery({ queryKey: ["receipts"], queryFn: () => listFn() });
  const [scanning, setScanning] = useState(false);
  const [prepared, setPrepared] = useState<PreparedReceipt | null>(null);
  const photoFn = useServerFn(receiptPhotoEnabled);
  const prepareFn = useServerFn(prepareReceipt);
  const photoOn = useQuery({
    queryKey: ["receipt-photo"],
    queryFn: () => photoFn(),
    staleTime: Infinity,
  }).data;

  const prepare = useMutation({
    mutationFn: async (from: string | File) => {
      if (typeof from === "string") return prepareFn({ data: { qr: from } });
      const { readQrFromPhoto, shrinkPhoto } = await import("./qr");
      const photo = await shrinkPhoto(from);
      const qr = await readQrFromPhoto(from).catch(() => null);
      return prepareFn({ data: { qr, photo } });
    },
    onSuccess: (r, from) => {
      // Foto sem leitura ainda vale: o dono preenche à mão.
      if (r.ok || typeof from !== "string") setPrepared(r);
      else toast.error(r.message ?? "Este QR code não é de uma nota.");
    },
    onError: () => toast.error("Não foi possível ler a notinha agora."),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["receipts"] });
    qc.invalidateQueries({ queryKey: ["ledger"] });
    qc.invalidateQueries({ queryKey: ["budget"] });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        {photoOn && (
          <Button asChild className="h-12" aria-disabled={prepare.isPending}>
            <label className={prepare.isPending ? "pointer-events-none" : ""}>
              <Camera className="mr-2 h-5 w-5" /> Fotografar notinha
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                disabled={prepare.isPending}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) prepare.mutate(file);
                }}
              />
            </label>
          </Button>
        )}
        <Button
          className="h-12"
          variant={photoOn ? "outline" : "default"}
          disabled={prepare.isPending}
          onClick={() => setScanning(true)}
        >
          <ScanLine className="mr-2 h-5 w-5" /> Escanear QR code
        </Button>
      </div>
      {prepare.isPending && (
        <p role="status" className="text-sm text-slate-500">
          Lendo a notinha…
        </p>
      )}

      {scanning && (
        <QrScanner
          onClose={() => setScanning(false)}
          onRead={(text) => {
            setScanning(false);
            prepare.mutate(text);
          }}
        />
      )}
      {prepared && (
        <ReceiptForm
          data={prepared}
          onClose={() => setPrepared(null)}
          onSaved={refresh}
        />
      )}

      {q.isLoading && <p className="text-sm text-slate-500">Carregando…</p>}
      {q.isError && (
        <p className="text-sm text-rose-600">
          Não foi possível carregar as notinhas.
        </p>
      )}
      {q.data?.length === 0 && (
        <p className="py-6 text-center text-sm text-slate-500">
          Nenhuma notinha ainda. Escaneie o QR code impresso no fim da nota.
        </p>
      )}
      {q.data && q.data.length > 0 && (
        <Card className="p-0 sm:p-0">
          <ul className="divide-y divide-slate-100">
            {q.data.map((r) => (
              <ReceiptRow key={r.id} receipt={r} onChanged={refresh} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function ReceiptRow({
  receipt: r,
  onChanged,
}: {
  receipt: ReceiptView;
  onChanged: () => void;
}) {
  const linkFn = useServerFn(linkReceiptEntry);
  const delFn = useServerFn(deleteReceipt);
  const [open, setOpen] = useState(r.options.length > 0);
  const onError = (e: unknown) =>
    toast.error(e instanceof Error ? e.message : "Não deu certo");
  const link = useMutation({
    mutationFn: (entry: string) => linkFn({ data: { receipt: r.id, entry } }),
    onSuccess: () => {
      toast.success("Notinha ligada ao lançamento");
      onChanged();
    },
    onError,
  });
  const del = useMutation({
    mutationFn: () => delFn({ data: { id: r.id } }),
    onSuccess: () => {
      toast.success("Notinha excluída");
      onChanged();
    },
    onError,
  });

  return (
    <li className="px-4 py-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-start justify-between gap-3 text-left"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-slate-800">
            {r.merchant}
          </span>
          <span className="mt-0.5 block text-xs text-slate-500">
            {fmtDate(r.issued_on)} · {PAYMENT_LABEL[r.payment]}
          </span>
          <span
            className={`mt-0.5 block text-xs ${r.entry ? "text-emerald-700" : "text-amber-700"}`}
          >
            {r.entry
              ? `Ligada a ${displayAccountName(r.entry.account)}`
              : r.options.length
                ? "Escolha o lançamento"
                : r.payment === "dinheiro"
                  ? "Sem lançamento"
                  : "Esperando o lançamento do banco"}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-sm font-semibold tabular-nums text-slate-900">
          {fmtBRL(r.total)}
          <ChevronDown
            className={`h-4 w-4 text-slate-400 transition ${open ? "rotate-180" : ""}`}
          />
        </span>
      </button>
      {open && (
        <div className="mt-2 space-y-3 rounded-lg bg-slate-50 p-3 text-sm">
          {!r.entry &&
            r.options.map((o) => (
              <div
                key={o.id}
                className="flex items-center justify-between gap-2"
              >
                <span className="min-w-0 text-xs text-slate-600">
                  <span className="block truncate text-slate-800">
                    {o.description}
                  </span>
                  {fmtDate(o.date)} · {displayAccountName(o.account)} ·{" "}
                  {fmtBRL(o.amount)}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={link.isPending}
                  onClick={() => link.mutate(o.id)}
                >
                  É este
                </Button>
              </div>
            ))}
          {r.entry && (
            <p className="text-xs text-slate-600">
              No extrato: {r.entry.description}, {fmtDate(r.entry.date)},{" "}
              {fmtBRL(r.entry.amount)}
            </p>
          )}
          {r.items.length > 0 ? (
            <ul className="space-y-1">
              {r.items.map((i, n) => (
                <li key={n} className="flex justify-between gap-3 text-xs">
                  <span className="text-slate-700">
                    {i.quantidade && i.quantidade !== 1
                      ? `${i.quantidade.toLocaleString("pt-BR")} × `
                      : ""}
                    {i.descricao}
                  </span>
                  <span className="shrink-0 tabular-nums text-slate-900">
                    {fmtBRL(i.valor)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500">Sem a lista de itens.</p>
          )}
          <button
            type="button"
            disabled={del.isPending}
            onClick={() => {
              if (confirm("Excluir esta notinha? O gasto continua no extrato."))
                del.mutate();
            }}
            className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-rose-600"
          >
            <Trash2 className="h-3.5 w-3.5" /> Excluir notinha
          </button>
        </div>
      )}
    </li>
  );
}
