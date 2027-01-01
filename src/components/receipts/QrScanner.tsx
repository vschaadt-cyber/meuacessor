import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ImageUp, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/** [só o quadrado do meio?, lado maior em pixels] */
const TRIES: [boolean, number][] = [
  [false, 1280],
  [true, 800],
  [true, 550],
  [true, 400],
  [true, 300],
];

/** Câmera ao vivo procurando o QR code; com a opção de usar uma foto já tirada. */
export function QrScanner({
  onRead,
  onClose,
}: {
  onRead: (text: string) => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const done = useRef(false);
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;
  const [message, setMessage] = useState("Aponte para o QR code da nota");

  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "environment",
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        const el = video.current!;
        el.srcObject = s;
        await el.play();
        const { readQr } = await import("./qr");
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        let attempt = 0;
        const tick = async () => {
          if (stopped || done.current) return;
          if (el.videoWidth) {
            // Impressão falhada só é lida em certas escalas: cada quadro tenta uma.
            const [centered, max] = TRIES[attempt++ % TRIES.length];
            const side = Math.min(el.videoWidth, el.videoHeight);
            const w = centered ? side : el.videoWidth;
            const h = centered ? side : el.videoHeight;
            const scale = Math.min(1, max / Math.max(w, h));
            canvas.width = Math.round(w * scale);
            canvas.height = Math.round(h * scale);
            ctx.drawImage(
              el,
              (el.videoWidth - w) / 2,
              (el.videoHeight - h) / 2,
              w,
              h,
              0,
              0,
              canvas.width,
              canvas.height,
            );
            const text = await readQr(
              ctx.getImageData(0, 0, canvas.width, canvas.height),
            ).catch(() => null);
            if (text && !stopped && !done.current) {
              done.current = true;
              onReadRef.current(text);
              return;
            }
          }
          timer = setTimeout(tick, 80);
        };
        void tick();
      } catch {
        if (!stopped)
          setMessage(
            "Sem acesso à câmera. Permita o uso nos ajustes do navegador ou use uma foto.",
          );
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function fromPhoto(file: File | undefined) {
    if (!file) return;
    setMessage("Lendo a foto…");
    const { readQrFromPhoto } = await import("./qr");
    const text = await readQrFromPhoto(file).catch(() => null);
    if (done.current) return;
    if (text) {
      done.current = true;
      onReadRef.current(text);
    } else {
      setMessage("Não achei o QR code nessa foto. Tente uma mais de perto.");
    }
  }

  // Direto no body: dentro da página, o menu de baixo ficaria por cima da câmera.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Escanear notinha"
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
    >
      <div className="relative min-h-0 flex-1">
        <video
          ref={video}
          playsInline
          muted
          className="h-full w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-60 w-60 rounded-2xl border-4 border-white/80" />
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="absolute right-4 top-[calc(1rem+env(safe-area-inset-top))] rounded-full bg-black/60 p-2.5"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="space-y-3 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-center">
        <p role="status" className="text-sm">
          {message}
        </p>
        <Button asChild variant="secondary" className="w-full">
          <label>
            <ImageUp className="mr-2 h-4 w-4" /> Usar uma foto
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                void fromPhoto(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </Button>
      </div>
    </div>,
    document.body,
  );
}
