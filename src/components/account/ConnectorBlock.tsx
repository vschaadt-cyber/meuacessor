import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmtBRL } from "@/core/format";
import {
  allowNewConnection,
  cutConnectorAccess,
  discardDraft,
  getConnector,
} from "@/functions/mcp.functions";

const when = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

const ACTIONS: Record<string, string> = {
  initialize: "Conectou",
  "server/discover": "Conectou",
  "tools/list": "Listou as ferramentas",
  resumo_do_mes: "Resumo do mês",
  quanto_posso_gastar: "Quanto posso gastar",
  gastos_por_categoria: "Gastos por categoria",
  contas_a_vencer: "Contas a vencer",
  saldos: "Saldos",
  buscar_lancamentos: "Buscar lançamentos",
  progresso_da_meta: "Progresso da meta",
  lancar_gasto: "Lançar gasto",
  corrigir_categoria: "Corrigir categoria",
  criar_lembrete: "Criar lembrete",
  marcar_conta_paga: "Marcar conta como paga",
  criar_rascunho_de_pagamento: "Criar rascunho de pagamento",
};
const OUTCOME: Record<string, string> = {
  ok: "",
  error: "falhou",
  limited: "bloqueada",
};

export function ConnectorBlock() {
  const load = useServerFn(getConnector);
  const cut = useServerFn(cutConnectorAccess);
  const discard = useServerFn(discardDraft);
  const allow = useServerFn(allowNewConnection);
  const [password, setPassword] = useState("");
  const qc = useQueryClient();
  const { data, isError, refetch } = useQuery({
    queryKey: ["connector"],
    queryFn: () => load(),
    staleTime: 0,
  });

  async function run(action: () => Promise<unknown>, done: string) {
    try {
      await action();
      toast.success(done);
    } catch {
      toast.error("Não foi possível concluir. Tente de novo.");
    }
    await qc.invalidateQueries({ queryKey: ["connector"] });
  }

  async function onAllow(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await allow({ data: { password } });
      if (!res.ok) return void toast.error(res.error);
      setPassword("");
      toast.success("Pode conectar no Claude nos próximos 10 minutos.");
    } catch {
      toast.error("Não foi possível concluir. Tente de novo.");
    }
    await qc.invalidateQueries({ queryKey: ["connector"] });
  }

  return (
    <section
      aria-labelledby="connector"
      className="space-y-4 rounded-2xl border bg-white p-6 shadow-sm"
    >
      <div>
        <h3 id="connector" className="font-medium text-slate-900">
          Claude (conector)
        </h3>
        <p className="text-sm text-slate-500">
          Pergunte ao Claude sobre seu dinheiro. Ele nunca paga nada.
        </p>
      </div>

      {isError && (
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          Não carregou. Tentar de novo
        </Button>
      )}
      {!data && !isError && (
        <p className="text-sm text-slate-500">Carregando…</p>
      )}

      {data && (
        <>
          {data.url ? (
            <div className="space-y-1">
              <p className="text-xs text-slate-500">
                Endereço para colar no Claude
              </p>
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={data.url}
                  aria-label="Endereço do conector"
                  onFocus={(e) => e.target.select()}
                />
                <Button
                  variant="outline"
                  aria-label="Copiar endereço"
                  onClick={() =>
                    navigator.clipboard.writeText(data.url!).then(
                      () => toast.success("Endereço copiado."),
                      () => toast.error("Selecione o endereço e copie."),
                    )
                  }
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-amber-700">
              O conector está desligado (falta APP_URL no servidor).
            </p>
          )}

          <form onSubmit={onAllow} className="space-y-2">
            <h4 className="text-sm font-medium text-slate-900">Nova conexão</h4>
            <p className="text-xs text-slate-500">
              {data.registrationUntil
                ? `Aberta até ${when(data.registrationUntil).slice(-5)}. Conecte no Claude agora.`
                : "Fechada. Abra antes de adicionar o conector no Claude."}
            </p>
            <Input
              type="password"
              autoComplete="current-password"
              aria-label="Senha para permitir nova conexão"
              placeholder="Sua senha"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Button
              type="submit"
              variant="outline"
              className="w-full whitespace-normal"
            >
              Permitir nova conexão por 10 minutos
            </Button>
          </form>

          <div className="space-y-2">
            <h4 className="text-sm font-medium text-slate-900">Conexões</h4>
            {data.connections.length === 0 && (
              <p className="text-sm text-slate-500">Nenhuma conexão ativa.</p>
            )}
            {data.connections.map((c) => (
              <div key={c.id} className="rounded-xl border px-3 py-2 text-sm">
                <p className="font-medium text-slate-900">{c.name}</p>
                <p className="text-xs text-slate-500">
                  Autorizada em {when(c.created_at)}
                  {c.last_used_at
                    ? ` · último uso ${when(c.last_used_at)}`
                    : ""}
                </p>
              </div>
            ))}
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="destructive" className="w-full">
                  Cortar o acesso
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    Cortar o acesso do Claude?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    Todas as conexões param na hora. Para usar de novo será
                    preciso autorizar outra vez.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Voltar</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => void run(() => cut(), "Acesso cortado.")}
                  >
                    Cortar o acesso
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>

          <div className="space-y-2">
            <h4 className="text-sm font-medium text-slate-900">
              Rascunhos de pagamento
            </h4>
            <p className="text-xs text-slate-500">
              Só anotações. Pague pelo banco; aqui você apenas descarta.
            </p>
            {data.drafts.length === 0 && (
              <p className="text-sm text-slate-500">Nenhum rascunho.</p>
            )}
            {data.drafts.map((d) => (
              <div
                key={d.id}
                className="flex items-start gap-2 rounded-xl border px-3 py-2 text-sm"
              >
                <div className="min-w-0 flex-1 break-words">
                  <p className="font-medium text-slate-900">
                    {d.payee} ·{" "}
                    <span className="tabular-nums">{fmtBRL(d.amount)}</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {d.method.toUpperCase()}
                    {d.due_date
                      ? ` · vence ${d.due_date.split("-").reverse().join("/")}`
                      : ""}
                    {d.note ? ` · ${d.note}` : ""}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void run(
                      () => discard({ data: { id: d.id } }),
                      "Rascunho descartado.",
                    )
                  }
                >
                  Descartar
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-1">
            <h4 className="text-sm font-medium text-slate-900">
              Últimas chamadas
            </h4>
            {data.calls.length === 0 && (
              <p className="text-sm text-slate-500">Nenhuma ainda.</p>
            )}
            <ul className="divide-y text-sm">
              {data.calls.map((c) => (
                <li key={c.id} className="flex justify-between gap-2 py-1.5">
                  <span className="min-w-0 truncate text-slate-700">
                    {ACTIONS[c.action] ?? c.action}
                    {OUTCOME[c.outcome] && (
                      <span className="text-rose-600">
                        {" "}
                        · {OUTCOME[c.outcome]}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-xs text-slate-500">
                    {when(c.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}
