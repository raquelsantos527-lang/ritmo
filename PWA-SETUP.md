# 🚀 Ritmo - Progressive Web App (PWA)

Seu espaço pessoal de produtividade transformado em aplicativo!

## ✨ Recursos da PWA

- ✅ **Instalável** - Funciona como app nativo no celular e desktop
- ✅ **Offline** - Funciona sem internet (com cache automático)
- ✅ **Rápido** - Carrega instantaneamente
- ✅ **Responsivo** - Adapta a qualquer tela
- ✅ **Sincronização** - Sincroniza com Firebase quando online
- ✅ **Notificações** - Receba atualizações mesmo com app fechado

---

## 📱 Como Instalar

### **No Android:**
1. Abra o Ritmo no Chrome
2. Toque no menu (⋮) → "Instalar app"
3. Ou procure por "Adicionar à tela inicial"
4. Pronto! Aparece como app na sua home screen

### **No iPhone/iPad:**
1. Abra no Safari
2. Toque no botão Compartilhar (↗)
3. Selecione "Adicionar à Tela Inicial"
4. Nomeie como "Ritmo"
5. Toque em "Adicionar"

### **No Windows/Mac:**
1. Abra no Chrome/Edge
2. Clique no ícone de instalação (⬇️+)
3. Ou use: Menu → "Instalar Ritmo"
4. Pronto! Aparece como app na sua máquina

---

## 🌐 Como Usar

### **Desenvolvimento Local (Live Server):**
```bash
# No VS Code
1. Abra a pasta do projeto
2. Clique direito em index.html
3. Selecione "Open with Live Server"
4. Acesse: http://localhost:5500
```

### **Em Produção (Firebase Hosting):**
```bash
npm install -g firebase-tools
firebase login
firebase deploy
```
Depois acesse: **https://ritmo-fb9fe.web.app**

---

## 📋 Arquivos PWA Adicionados

| Arquivo | Função |
|---------|--------|
| `manifest.json` | Configuração do app (nome, ícones, cores) |
| `service-worker.js` | Cache offline e sincronização |
| `index.html` (atualizado) | Meta tags PWA adicionadas |

---

## 🔧 Funcionalidades PWA

### **1. Cache Offline**
- Arquivos locais são cacheados automaticamente
- Funciona sem internet
- Sincroniza quando voltar online

### **2. Atalhos no Menu (Android)**
- "Nova Tarefa" - Cria tarefa rápida
- "Meu Painel" - Vai direto para painel completo

### **3. Ícones Adaptativos**
- Diferentes tamanhos para dispositivos
- Ícones mascaráveis para Android
- Safari adaptive icons para iOS

### **4. Sincronização Automática**
- Sincroniza com Firebase quando online
- Salva localmente quando offline
- Sincroniza automaticamente ao voltar

---

## 📊 Compatibilidade

| Sistema | Suporte | Método |
|---------|---------|--------|
| **Android** | ✅ Chrome, Edge, Samsung | Menu do navegador |
| **iOS** | ✅ Safari | Botão Compartilhar |
| **Windows** | ✅ Chrome, Edge, Brave | Menu do navegador |
| **macOS** | ✅ Chrome, Edge, Brave | Menu do navegador |
| **Linux** | ✅ Chrome, Edge, Brave | Menu do navegador |

---

## 🐛 Troubleshooting

**App não instala?**
- Certifique-se de usar HTTPS em produção
- No localhost funciona direto
- Limpe o cache do navegador

**Não sincroniza com Firebase?**
- Verifique conexão com internet
- Autorize localhost no Firebase Console
- Abra console (F12) e procure erros

**Quer atualizar o app?**
- Novas versões são baixadas automaticamente
- Recarregue o app para usar a versão mais nova

---

## 🎯 Próximos Passos

1. **Testar localmente** com Live Server
2. **Instalar como app** no seu celular/PC
3. **Fazer login** com Google
4. **Criar tarefas** e testar offline
5. **Deploy em produção** com Firebase Hosting

---

## 📝 Notas

- PWA é ideal para web + mobile + desktop em um só lugar
- Funciona offline com sync automático
- Não precisa instalar via app store
- Economiza espaço comparado a app nativo

---

**Desenvolvido com ❤️ usando Firebase + PWA**
