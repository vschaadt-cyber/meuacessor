/** HTML da tela de consentimento (sem JavaScript; celular primeiro). */
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} — Meu Acessor</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;background:#f8fafc;color:#0f172a;font:15px/1.5 system-ui,-apple-system,sans-serif}
main{width:100%;max-width:24rem;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;box-shadow:0 1px 3px rgba(15,23,42,.08)}
h1{margin:0 0 12px;font-size:20px}p,ul{margin:0 0 12px;color:#475569;font-size:14px}ul{padding-left:18px}
.host{background:#f1f5f9;border-radius:10px;padding:10px 12px;color:#0f172a;word-break:break-all}
label{display:block;font-size:14px;font-weight:500;margin:0 0 6px}
input[type=password]{width:100%;height:44px;border:1px solid #cbd5e1;border-radius:8px;padding:0 12px;font-size:16px;margin-bottom:12px}
button{width:100%;height:44px;border-radius:8px;font-size:15px;font-weight:600;cursor:pointer;border:1px solid #0f172a;background:#0f172a;color:#fff;margin-bottom:8px}
button.no{background:#fff;color:#0f172a;border-color:#cbd5e1}.err{color:#dc2626}
</style></head><body><main>${body}</main></body></html>`;
}

export const errorPage = (message: string) =>
  page(
    "Não foi possível conectar",
    `<h1>Não foi possível conectar</h1><p>${esc(message)}</p>`,
  );

export function consentPage(p: {
  clientName: string;
  redirectUri: string;
  email: string;
  requestId: string;
  csrf: string;
  error?: string;
}): string {
  return page(
    "Autorizar acesso",
    `<h1>Conectar ao Claude?</h1>
<p><strong>${esc(p.clientName)}</strong> (nome informado pelo próprio aplicativo) quer acessar o Meu Acessor de ${esc(p.email)}.</p>
<p>Poderá:</p>
<ul><li>ver resumo, gastos, contas, saldos e lançamentos</li><li>lançar gasto, registrar notinha, corrigir categoria, criar lembrete e marcar conta como paga</li><li>ver, anotar e concluir compromissos, pendências e recados da secretária</li><li>anotar rascunho de pagamento (não paga nada)</li></ul>
<p>Depois de autorizar, o código de acesso vai para:</p>
<p class="host"><strong>${esc(new URL(p.redirectUri).host)}</strong><br>${esc(p.redirectUri)}</p>
<p>Só autorize se foi você que acabou de clicar em conectar, no Claude.</p>
<form method="post" action="/oauth/authorize">
<input type="hidden" name="request_id" value="${esc(p.requestId)}">
<input type="hidden" name="csrf" value="${esc(p.csrf)}">
${p.error ? `<p class="err" role="alert">${esc(p.error)}</p>` : ""}
<label for="pw">Digite sua senha do Meu Acessor</label>
<input id="pw" type="password" name="password" autocomplete="current-password">
<button type="submit" name="decision" value="approve">Autorizar</button>
<button type="submit" name="decision" value="deny" class="no">Cancelar</button>
</form>`,
  );
}
