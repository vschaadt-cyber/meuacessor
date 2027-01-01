/**
 * Texto livre (descrição de lançamento, favorecido, nome de conta) antes de sair para o Claude:
 * sem documentos, números de conta ou caracteres de controle, e com tamanho limitado.
 */
export function cleanText(value: unknown, max = 120): string {
  if (typeof value !== "string") return "";
  return (
    value
      // controle, bidi e caracteres invisíveis
      .replace(
        /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g,
        " ",
      )
      // hashes e chaves em hexadecimal (antes das regras de documento, que comeriam um pedaço)
      .replace(/[0-9a-f]{32,}/gi, "[chave]")
      // CNPJ, CPF (também mascarado pelo banco) e e-mail (chave Pix)
      .replace(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/g, "[doc]")
      .replace(/[\d*•]{3}\.[\d*•]{3}\.[\d*•]{3}-[\d*•]{2}/g, "[doc]")
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
      // agência e conta curtas: pelo rótulo ("ag 0001", "c/c 1234-5") ou pelo dígito verificador
      .replace(
        /\b(ag(?:[eê]ncia)?|c\/c|cc|cta|conta(?:\s+corrente)?|cp|poupan[cç]a)\b(\.?\s*(?:n[ºo°]\.?)?\s*[:#-]?\s*)\d{2,}(?:[.\s]?\d+)*(?:-[\dxX]\b)?/gi,
        "$1$2[número]",
      )
      .replace(/\b\d{3,}-[\dxX]\b/g, "[número]")
      // chave aleatória do Pix e sequências longas (conta, cartão, telefone, boleto)
      .replace(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
        "[chave]",
      )
      .replace(/\d(?:[ .-]?\d){5,}(?:-[\dxX])?/g, "[número]")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max)
  );
}
