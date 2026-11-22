// Ponte com o Android: arquivo de backup, lembretes e widget. No navegador
// (demonstração), o backup baixa como arquivo e o resto não faz nada.
import { registerPlugin } from "@capacitor/core";
import { agendaDiaria, agendaRecarga, dadosWidget } from "./funcoes.js";

export const ehApp = () => Boolean(globalThis.Capacitor?.isNativePlatform?.());

// ---------- Exportar arquivo ----------
// No app: grava no cache e abre o "Compartilhar" do Android (Drive, Arquivos,
// WhatsApp, e-mail...). No navegador: baixa o arquivo.
export async function exportarArquivo(nome, texto, tipo) {
  if (!ehApp()) {
    const url = URL.createObjectURL(new Blob([texto], { type: tipo }));
    const a = Object.assign(document.createElement("a"), { href: url, download: nome });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return "baixado";
  }
  const { Filesystem, Directory, Encoding } = await import("@capacitor/filesystem");
  const { Share } = await import("@capacitor/share");
  const { uri } = await Filesystem.writeFile({ path: nome, data: texto, directory: Directory.Cache, encoding: Encoding.UTF8 });
  try {
    await Share.share({ title: nome, files: [uri], dialogTitle: "Salvar o backup do Livre" });
  } catch (e) {
    // Fechar a janela de compartilhar sem escolher nada não é erro.
    if (!/cancel/i.test(String(e?.message || e))) throw e;
    return "cancelado";
  }
  return "compartilhado";
}

// ---------- Lembretes ----------
// Preferências só deste aparelho.
const CHAVE_LEMBRETES = "livre-lembretes";
export function lerLembretes() {
  try { return { diario: false, hora: "21:00", recarga: false, ...JSON.parse(localStorage.getItem(CHAVE_LEMBRETES) || "{}") }; }
  catch { return { diario: false, hora: "21:00", recarga: false }; }
}
export function salvarLembretes(prefs) {
  try { localStorage.setItem(CHAVE_LEMBRETES, JSON.stringify(prefs)); } catch {}
}
// Pede a permissão de notificações (Android 13+). Devolve true se pode avisar.
export async function pedirPermissaoAvisos() {
  if (!ehApp()) return false;
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  let p = await LocalNotifications.checkPermissions();
  if (p.display !== "granted") p = await LocalNotifications.requestPermissions();
  return p.display === "granted";
}
// Refaz a agenda: o diário nos próximos 30 dias (pulando hoje se já lançou)
// e a recarga nos próximos 6 meses. Chamado ao abrir o app e a cada mudança.
let ultimaAgenda = "";
export async function agendarLembretes(livre, prefs = lerLembretes()) {
  if (!ehApp()) return;
  const [h, m] = String(prefs.hora || "21:00").split(":").map(Number);
  const lista = [
    ...(prefs.diario ? agendaDiaria({ livre, hora: h, minuto: m, dias: 30 }).map((x) => ({ ...x, tipo: "diario" })) : []),
    ...(prefs.recarga ? agendaRecarga({ meses: 6 }).map((x) => ({ ...x, tipo: "recarga" })) : [])
  ];
  const assinatura = JSON.stringify(lista.map((x) => [x.id, +x.at]));
  if (assinatura === ultimaAgenda) return;
  ultimaAgenda = assinatura;
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const pend = await LocalNotifications.getPending();
  const nossos = pend.notifications.filter((n) => n.id >= 1000 && n.id < 2100);
  if (nossos.length) await LocalNotifications.cancel({ notifications: nossos.map((n) => ({ id: n.id })) });
  if (!lista.length) return;
  if ((await LocalNotifications.checkPermissions()).display !== "granted") return;
  await LocalNotifications.schedule({
    notifications: lista.map((x) => ({
      id: x.id, title: x.titulo, body: x.texto,
      schedule: { at: x.at, allowWhileIdle: true },
      extra: { tipo: x.tipo }
    }))
  });
}
// Ao tocar no aviso: o diário abre "Novo gasto"; o da recarga abre VA e VR.
export async function aoTocarLembrete(cb) {
  if (!ehApp()) return;
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  LocalNotifications.addListener("localNotificationActionPerformed", (acao) => cb(acao?.notification?.extra?.tipo || ""));
}

// ---------- Widget da tela inicial ----------
const LivreWidget = registerPlugin("LivreWidget");
let ultimoWidget = "";
export function atualizarWidget(livre) {
  if (!ehApp()) return;
  const dados = dadosWidget(livre);
  const texto = JSON.stringify(dados);
  if (texto === ultimoWidget) return;
  ultimoWidget = texto;
  LivreWidget.atualizar(dados).catch((e) => console.warn("Widget:", e));
}
