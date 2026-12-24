// ===== Filtro de dados sensíveis =====
// Tudo o que é texto livre escrito por você (título de tarefa, observação,
// nome de gasto, item de lista…) passa por limpar() antes de sair do
// conector. Não dá para saber de antemão o que foi digitado ali, então o
// filtro trabalha por padrão de texto:
//   1. linha que fala de senha, login, PIN, token ou código de acesso → some
//      inteira (vira "[trecho oculto]");
//   2. e-mail → "[e-mail]";
//   3. número comprido (cartão, conta, CPF, telefone, documento) → só os 4
//      últimos dígitos: "•••• 1234".
// Datas, valores em reais e números de lei ("Lei 13.709/2018") continuam.

// Palavras que indicam dado de acesso. \b = começo/fim de palavra, então
// "pin" não pega "Pinterest" e "login" pega "login" mas não "logística".
const LINHA_DE_ACESSO = new RegExp(
  [
    "\\b(senhas?|password|passwd|logins?|pin|pins|tokens?|cvv|cvc)\\b",
    "c[óo]digos?\\s+(de\\s+)?(acesso|seguran[çc]a|verifica[çc][ãa]o|barras|confirma[çc][ãa]o)",
    "c[óo]digo\\s*[:=]",
    "\\b(usu[áa]rio|user)\\s*[:=]"
  ].join("|"),
  "i"
);

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

// Um "número": dígitos que podem ter ponto, traço, barra ou espaço no meio
// (1234 5678 9012 3456, 123.456.789-00, 12345-6).
const NUMERO = /\d(?:[\d.\-/]|\s(?=\d))*\d|\d/g;

const MIN_DIGITOS = 6;

function numeroPermitido(trecho, antes, depois) {
  // Datas: 24/12, 24/12/2026, 2026-12-24.
  if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(trecho)) return true;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trecho)) return true;
  // Número de lei/resolução: 13.709/2018, 12.813/2013.
  if (/^\d{1,3}\.\d{3}\/\d{2,4}$/.test(trecho)) return true;
  // Dinheiro: "R$ 1.234" ou "1.234,56".
  if (/R\$\s*$/.test(antes)) return true;
  if (/^,\d{2}(?!\d)/.test(depois)) return true;
  return false;
}

function mascararNumeros(texto) {
  return texto.replace(NUMERO, (trecho, pos, inteiro) => {
    const digitos = trecho.replace(/\D/g, "");
    if (digitos.length < MIN_DIGITOS) return trecho;
    const antes = inteiro.slice(Math.max(0, pos - 4), pos);
    const depois = inteiro.slice(pos + trecho.length, pos + trecho.length + 4);
    if (numeroPermitido(trecho, antes, depois)) return trecho;
    return "•••• " + digitos.slice(-4);
  });
}

// Limpa um texto livre. Devolve "" para vazio.
function limpar(valor) {
  if (valor == null) return "";
  return String(valor)
    .split(/\r?\n/)
    .map((linha) => {
      if (LINHA_DE_ACESSO.test(linha)) return "[trecho oculto]";
      return mascararNumeros(linha.replace(EMAIL, "[e-mail]"));
    })
    .join("\n")
    .trim();
}

// Só a primeira linha, limpa e curta (para caber numa linha do resumo).
function primeiraLinha(valor, max = 80) {
  const linha = limpar(valor).split("\n").find((l) => l.trim()) || "";
  return linha.length > max ? linha.slice(0, max - 1).trimEnd() + "…" : linha;
}

module.exports = { limpar, primeiraLinha };
