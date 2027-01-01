import { useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ConnectorBlock } from "@/components/account/ConnectorBlock";
import { GoogleBlock } from "@/components/account/GoogleBlock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changePassword, logout } from "@/functions/auth.functions";

export const Route = createFileRoute("/_authenticated/conta")({
  head: () => ({ meta: [{ title: "Minha conta — Meu Acessor" }] }),
  component: AccountSettingsPage,
});

function AccountSettingsPage() {
  const { user } = Route.useRouteContext();
  const save = useServerFn(changePassword);
  const doLogout = useServerFn(logout);
  const navigate = useNavigate();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (next !== confirm) return setError("A confirmação não bate com a nova senha.");
    setBusy(true);
    try {
      const res = await save({ data: { current, next } });
      if (!res.ok) return setError(res.error);
      setCurrent("");
      setNext("");
      setConfirm("");
      toast.success("Senha alterada. Os outros aparelhos, o Claude e o Google foram desconectados.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível trocar a senha.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Minha conta</h2>
        <p className="text-sm text-slate-500">Entrando como {user.email}</p>
      </div>
      <GoogleBlock />
      <ConnectorBlock />
      <form onSubmit={onSubmit} className="space-y-4 rounded-2xl border bg-white p-6 shadow-sm">
        <h3 className="font-medium text-slate-900">Trocar senha</h3>
        <div className="space-y-2">
          <Label htmlFor="current">Senha atual</Label>
          <Input id="current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="next">Nova senha</Label>
          <Input id="next" type="password" autoComplete="new-password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} />
          <p className="text-xs text-slate-500">Pelo menos 10 caracteres.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm">Confirmar nova senha</Label>
          <Input id="confirm" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <Button type="submit" disabled={busy}>
          {busy ? "Salvando..." : "Trocar senha"}
        </Button>
      </form>
      <Button
        variant="outline"
        className="w-full"
        onClick={async () => {
          await doLogout();
          await navigate({ to: "/login" });
        }}
      >
        Sair deste aparelho
      </Button>
    </div>
  );
}
