import { useState, type FormEvent } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getAuthOptions, getSessionUser, login } from "@/functions/auth.functions";

export const Route = createFileRoute("/login")({
  ssr: false,
  validateSearch: z.object({ redirect: z.string().optional(), error: z.string().optional() }),
  beforeLoad: async () => {
    if (await getSessionUser()) throw redirect({ to: "/" });
  },
  loader: () => getAuthOptions(),
  component: LoginPage,
});

function LoginPage() {
  const { redirect: back, error: urlError } = Route.useSearch();
  const options = Route.useLoaderData();
  const navigate = useNavigate();
  const doLogin = useServerFn(login);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(urlError && urlError !== "google" ? urlError : null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await doLogin({ data: { email, password } });
      if (!res.ok) return setError(res.error);
      // Só aceita voltar para caminhos internos.
      const target =
        back && back.startsWith("/") && !back.startsWith("//") ? back : "/";
      // Autorização de conector é uma página do servidor: precisa de carregamento completo.
      if (target.startsWith("/oauth/")) window.location.assign(target);
      else await navigate({ href: target });
    } catch {
      setError("Não foi possível entrar agora. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-sm space-y-5 rounded-2xl border bg-white p-8 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <Wallet className="h-6 w-6 text-slate-900" />
          <h1 className="text-xl font-semibold text-slate-900">Meu Acessor</h1>
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Senha</Label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "Entrando..." : "Entrar"}
        </Button>
        {options?.google && (
          <>
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span className="h-px flex-1 bg-slate-200" />
              ou
              <span className="h-px flex-1 bg-slate-200" />
            </div>
            <Button asChild variant="outline" className="w-full">
              <a href="/auth/google">
                <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                  <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.24 1.4-1.7 4.1-5.5 4.1-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z" />
                </svg>
                Entrar com Google
              </a>
            </Button>
          </>
        )}
      </form>
    </div>
  );
}
