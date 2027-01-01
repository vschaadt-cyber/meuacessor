/** Bloco "Google Agenda e Drive" da Minha conta. */
import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  connectGoogle,
  disconnectGoogle,
  getGoogleStatus,
  syncGoogleNow,
} from "@/functions/google.functions";

const RETURN: Record<string, string> = {
  ok: "Google conectado. A Agenda e o Drive serão atualizados em instantes.",
  denied: "Autorização cancelada no Google.",
  scopes: "Marque as duas permissões (Agenda e Drive) na tela do Google.",
  expired: "O pedido expirou. Tente conectar de novo.",
  failed: "O Google não concluiu a autorização. Tente de novo.",
};

export function GoogleBlock() {
  const qc = useQueryClient();
  const fetchStatus = useServerFn(getGoogleStatus);
  const connect = useServerFn(connectGoogle);
  const disconnect = useServerFn(disconnectGoogle);
  const syncNow = useServerFn(syncGoogleNow);
  const q = useQuery({ queryKey: ["google"], queryFn: () => fetchStatus() });
  const [password, setPassword] = useState("");

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("google");
    if (!result) return;
    const message = RETURN[result];
    if (message) (result === "ok" ? toast.success : toast.error)(message);
    url.searchParams.delete("google");
    window.history.replaceState(window.history.state, "", url);
  }, []);

  const start = useMutation({
    mutationFn: () => connect({ data: { password } }),
    onSuccess: (res) => {
      if (res.ok) window.location.assign(res.url);
      else toast.error(res.error);
    },
    onError: () => toast.error("Não foi possível iniciar a conexão."),
  });
  const stop = useMutation({
    mutationFn: () => disconnect(),
    onSuccess: (res) => {
      if (res.revoked) toast.success("Google desconectado.");
      else
        toast.warning(
          "Apagado daqui, mas o Google não confirmou. Remova também em myaccount.google.com/connections.",
        );
      void qc.invalidateQueries({ queryKey: ["google"] });
    },
    onError: () => toast.error("Não foi possível desconectar."),
  });
  const sync = useMutation({
    mutationFn: () => syncNow(),
    onSuccess: ({ result }) => {
      if (result === "ok") toast.success("Agenda e Drive atualizados.");
      else if (result === "busy") toast.message("Já está atualizando.");
      else if (result === "revoked")
        toast.error("O acesso ao Google caiu. Conecte de novo.");
      else toast.error("Não foi possível atualizar agora.");
      void qc.invalidateQueries({ queryKey: ["google"] });
    },
    onError: () => toast.error("Não foi possível atualizar agora."),
  });

  if (!q.data) return null;
  const { missing, status, lastSyncAt, redirectUri } = q.data;
  const connected = status === "connected";

  return (
    <section className="space-y-3 rounded-2xl border bg-white p-6 shadow-sm">
      <h3 className="font-medium text-slate-900">Google Agenda e Drive</h3>
      <p className="text-sm text-slate-500">
        Vencimentos e revisões no calendário "Meu Acessor"; comprovantes e
        fechamento na pasta "Meu Acessor" do seu Drive.
      </p>
      {missing.length > 0 ? (
        <div className="space-y-1 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
          <p>
            Ainda não configurado no servidor. Falta no .env:{" "}
            {missing.join(", ")}.
          </p>
          {redirectUri && (
            <p className="break-all">URI de redirecionamento: {redirectUri}</p>
          )}
          <p>O passo a passo está em docs/fase3-google.md.</p>
        </div>
      ) : connected ? (
        <div className="space-y-2">
          <p className="text-sm text-emerald-700">
            Conectado.
            {lastSyncAt &&
              ` Atualizado em ${new Date(lastSyncAt).toLocaleString("pt-BR")}.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={sync.isPending}
              onClick={() => sync.mutate()}
            >
              {sync.isPending ? "Atualizando..." : "Atualizar agora"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={stop.isPending}
              onClick={() => stop.mutate()}
            >
              Desconectar
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            start.mutate();
          }}
        >
          {status === "revoked" && (
            <p className="text-sm text-amber-700">
              O acesso anterior caiu. Conecte de novo.
            </p>
          )}
          <Input
            type="password"
            autoComplete="current-password"
            aria-label="Senha do app"
            placeholder="Sua senha do app"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Button type="submit" size="sm" disabled={start.isPending}>
            Conectar Google
          </Button>
        </form>
      )}
    </section>
  );
}
