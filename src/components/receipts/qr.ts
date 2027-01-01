/** Leitor de QR code no aparelho (WebAssembly servido pelo próprio app; a foto não sai do celular). */
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import wasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";

prepareZXingModule({
  overrides: {
    locateFile: (path: string, prefix: string) =>
      path.endsWith(".wasm") ? wasmUrl : prefix + path,
  },
});

export async function readQr(image: ImageData | Blob): Promise<string | null> {
  const found = await readBarcodes(image, {
    formats: ["QRCode"],
    tryHarder: true,
    maxNumberOfSymbols: 1,
  });
  return found[0]?.text || null;
}

/** Foto da galeria: nota inteira costuma ter o QR pequeno, então tenta também por pedaços. */
export async function readQrFromPhoto(file: Blob): Promise<string | null> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const read = async (
    x: number,
    y: number,
    w: number,
    h: number,
    max: number,
  ) => {
    const scale = Math.min(1, max / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    ctx.drawImage(bitmap, x, y, w, h, 0, 0, canvas.width, canvas.height);
    return readQr(ctx.getImageData(0, 0, canvas.width, canvas.height));
  };
  const { width: W, height: H } = bitmap;
  try {
    for (const max of [1600, 1000, 2600]) {
      const hit = await read(0, 0, W, H, max);
      if (hit) return hit;
    }
    // Janelas quadradas com metade de sobreposição, em duas reduções.
    const side = Math.round(Math.min(W, H) * 0.7);
    for (const max of [900, 500]) {
      for (let y = 0; ; y = Math.min(y + side / 2, H - side)) {
        for (let x = 0; ; x = Math.min(x + side / 2, W - side)) {
          const hit = await read(x, y, side, side, max);
          if (hit) return hit;
          if (x >= W - side) break;
        }
        if (y >= H - side) break;
      }
    }
    return null;
  } finally {
    bitmap.close();
  }
}

/** Foto reduzida em JPEG (base64), para a leitura da nota inteira no servidor. */
export async function shrinkPhoto(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
}
