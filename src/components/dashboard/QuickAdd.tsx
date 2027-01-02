import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { CalendarPlus, PiggyBank, Plus, ReceiptText, Repeat, Wallet } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { NewEntryDialog } from "@/components/ledger/NewEntryDialog";
import { SaveDialog } from "@/components/budget/SaveDialog";
import { useLedger } from "@/hooks/useLedger";

/** Botão "+" da barra do celular: tudo o que se registra à mão, em um lugar só. */
export function QuickAdd() {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<"entry" | "saving" | null>(null);
  const navigate = useNavigate();

  const actions = [
    {
      icon: ReceiptText,
      label: "Registrar notinha",
      hint: "Pela nota fiscal, ligada ao cartão",
      run: () => navigate({ to: "/notas" }),
    },
    {
      icon: Wallet,
      label: "Lançar gasto ou entrada",
      hint: "O que o banco não mostra, como dinheiro",
      run: () => setForm("entry"),
    },
    {
      icon: CalendarPlus,
      label: "Anotar compromisso ou recado",
      hint: "Com dia e hora, se tiver",
      run: () => navigate({ to: "/secretaria", search: { novo: 1 } }),
    },
    {
      icon: Repeat,
      label: "Nova conta fixa",
      hint: "Aluguel, academia, internet",
      run: () => navigate({ to: "/recorrentes", search: { novo: 1 } }),
    },
    { icon: PiggyBank, label: "Guardei dinheiro", hint: "Conta para a meta do mês", run: () => setForm("saving") },
  ];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label="Registrar"
        className="flex h-12 w-12 items-center justify-center rounded-full bg-buoy text-buoy-ink transition active:scale-95"
      >
        <Plus className="h-6 w-6 stroke-[2.4]" />
      </button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          className="rounded-t-3xl border-0 p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]"
        >
          <SheetTitle className="text-lg">O que você quer registrar?</SheetTitle>
          <SheetDescription className="sr-only">Escolha uma opção</SheetDescription>
          <ul className="mt-3">
            {actions.map(({ icon: Icon, label, hint, run }) => (
              <li key={label}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    void run();
                  }}
                  className="flex min-h-16 w-full items-center gap-4 rounded-xl px-1 text-left active:bg-slate-100"
                >
                  <Icon className="h-6 w-6 shrink-0 text-slate-700" />
                  <span>
                    <span className="block text-base font-medium text-slate-900">{label}</span>
                    <span className="block text-sm text-slate-500">{hint}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </SheetContent>
      </Sheet>

      {form === "entry" && <EntryForm onClose={() => setForm(null)} />}
      {form === "saving" && <SaveDialog onClose={() => setForm(null)} />}
    </>
  );
}

function EntryForm({ onClose }: { onClose: () => void }) {
  const { data } = useLedger();
  return <NewEntryDialog accounts={data.accounts} onClose={onClose} />;
}
