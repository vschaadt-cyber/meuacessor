import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useBudgetMutations } from "@/hooks/useBudget";
import { moneyText, parseMoney } from "./shared";

/** "Já guardei" (ou "Retirei", com `withdraw`). Monte só enquanto estiver aberto. */
export function SaveDialog({
  suggested,
  withdraw = false,
  onClose,
}: {
  suggested?: number;
  withdraw?: boolean;
  onClose: () => void;
}) {
  const { addSaving } = useBudgetMutations();
  const [amount, setAmount] = useState(
    suggested && suggested >= 1 ? moneyText(suggested) : "",
  );
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const value = parseMoney(amount);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!value || value <= 0) return;
    addSaving.mutate(
      {
        amount: withdraw ? -value : value,
        date: date || undefined,
        note: note.trim() || undefined,
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[calc(100vw-1.5rem)] rounded-2xl sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {withdraw ? "Retirei da poupança" : "Já guardei"}
          </DialogTitle>
          <DialogDescription>
            {withdraw
              ? "Quanto você tirou do que estava guardado?"
              : "Quanto você separou? Aqui é só a anotação."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="save-amount">Valor (R$)</Label>
            <Input
              id="save-amount"
              inputMode="decimal"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0,00"
              className="h-11 text-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="save-date">Dia (vazio = hoje)</Label>
              <Input
                id="save-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="save-note">Anotação</Label>
              <Input
                id="save-note"
                value={note}
                maxLength={200}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>
          <Button
            type="submit"
            className="h-11 w-full"
            disabled={addSaving.isPending || !value || value <= 0}
          >
            {addSaving.isPending ? "Salvando…" : "Salvar"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
