# 📦 Ritmo - Build & Distribuição (Electron App)

Guia completo para criar um app instalável do Ritmo!

---

## ⚙️ **Pré-requisitos**

Você precisa ter instalado:
- **Node.js** (com npm)
- **Git** (opcional)

### **Instalar Node.js:**
1. Vá para: https://nodejs.org/
2. Baixe a versão **LTS** (recomendado)
3. Instale (marque todas as opções)
4. Reinicie o computador

### **Verificar instalação:**
```powershell
node --version
npm --version
```

---

## 🚀 **Passo 1: Preparar o Projeto**

```powershell
# Navegue para a pasta do projeto
cd C:\Users\raque\Documents\Codex\2026-08-28\eu-gostar\outputs\ritmo

# Instale as dependências
npm install
```

⏳ Isso pode levar 5-10 minutos...

---

## 🧪 **Passo 2: Testar o App (Desenvolvimento)**

```powershell
# Abra em desenvolvimento (com DevTools)
npm start
```

Isso abre o app Electron! Você pode:
- Testar todas as funcionalidades
- Logar com Google
- Criar tarefas
- Abrir DevTools (F12)

---

## 📦 **Passo 3: Criar o Instalador**

### **Para Windows (.exe instalável):**
```powershell
npm run build-win
```

Cria:
- `dist/Ritmo Setup 1.0.0.exe` - Instalador completo
- `dist/Ritmo 1.0.0.exe` - Versão portátil (sem instalação)

### **Para macOS (.dmg):**
```bash
npm run build-mac
```

### **Para Linux (.AppImage + .deb):**
```bash
npm run build-linux
```

### **Para todos os sistemas:**
```powershell
npm run build-all
```

---

## 📥 **Passo 4: Distribuir o App**

### **Opção A: Compartilhar por email/nuvem**
1. Vá para: `dist/`
2. Pegue o arquivo `.exe` (ou `.dmg` / `.AppImage`)
3. Envie para quem quiser

### **Opção B: Colocar em site**
1. Upload do `.exe` para seu servidor
2. Compartilhe o link para download

### **Opção C: GitHub Releases**
```powershell
# Crie uma release no GitHub
# Faça upload dos arquivos do dist/
```

---

## 💾 **Estrutura de Arquivos**

```
ritmo/
├── main.js                 # Arquivo principal Electron
├── preload.js              # Segurança/API
├── package.json            # Dependências + build config
├── index.html              # App web
├── styles.css
├── app.js
├── service-worker.js
├── manifest.json
├── firebase-config.js
├── dist/                   # 📦 Instaladores criados aqui
│   ├── Ritmo Setup 1.0.0.exe
│   ├── Ritmo 1.0.0.exe
│   └── ...
└── node_modules/           # Dependências (criado por npm install)
```

---

## 🔧 **Troubleshooting**

### **Erro: "npm: comando não reconhecido"**
- Node.js não está instalado
- Reinicie o PowerShell depois de instalar

### **Erro: "electron not found"**
```powershell
npm install
```

### **App não abre**
- Verifique se Firebase está configurado
- Adicione `localhost` nas autoridades JavaScript do Firebase

### **Build muito grande (500MB+)**
- Isso é normal (Chromium + dependências)
- Para reduzir, use `asar`:
```json
{
  "build": {
    "asar": true
  }
}
```

---

## 📊 **Tamanhos Esperados**

| Arquivo | Tamanho |
|---------|---------|
| Ritmo Setup.exe | ~150-200 MB |
| Ritmo (portátil).exe | ~150-200 MB |
| Ritmo.dmg (macOS) | ~150-200 MB |
| Ritmo.AppImage (Linux) | ~150-200 MB |

---

## 🎯 **Checklist de Deploy**

- [ ] `npm install` completou sem erros
- [ ] `npm start` abre o app
- [ ] App consegue logar com Google
- [ ] Tarefas funcionam offline
- [ ] `npm run build-win` cria instalador
- [ ] Instalador (`.exe`) pode ser executado
- [ ] App instalado funciona corretamente

---

## 📱 **Alternativas (PWA vs Electron)**

| Aspecto | PWA | Electron |
|--------|-----|----------|
| **Tamanho** | < 5 MB | 150-200 MB |
| **Instalação** | 2 cliques (Chrome) | Executável |
| **Offline** | ✅ Sim | ✅ Sim |
| **Performance** | Ótimo | Excelente |
| **App Store** | ❌ Não | ❌ Pode via distribuição |
| **Desktop** | ✅ Sim | ✅ Sim |
| **Mobile** | ✅ Sim | ❌ Não (use React Native) |

**Recomendação:**
- PWA = Para web + mobile
- Electron = Para desktop standalone

---

## 🚀 **Próximos Passos**

1. **Instale Node.js** (se não tiver)
2. **Execute `npm install`**
3. **Teste com `npm start`**
4. **Crie instalador com `npm run build-win`**
5. **Compartilhe o `.exe`**

---

## 📝 **Notas Importantes**

- O app é **totalmente portátil** - funciona sem internet (com cache)
- Sincroniza com Firebase quando online
- Não precisa de permissões administrativas para instalar
- Cada versão do Windows precisa de um `.exe` separado

---

**Desenvolvido com ❤️ usando Electron + Firebase**

Dúvidas? Execute `npm run build-win` e me avisa se der erro! 🎉
