# Screen Room 3.0 — Frutiger Aero

Salas para transmitir **a tela ou a câmera** em baixa latência (WebRTC), com visual Frutiger Aero
(céu, vidro, bolhas e botões brilhantes). **Um único app** que roda no PC e no celular: é um
PWA, então pode ser **instalado** no Windows (Chrome/Edge) e no Android (Chrome) como um app normal,
com ícone, tela cheia e sem barra do navegador.

## Novidades da 3.0

- Visual Frutiger Aero completo, responsivo (PC, tablet e celular, em pé ou deitado).
- **App instalável (PWA)** no PC e no Android — botão "Instalar o app" aparece na tela inicial.
- **Câmera** como alternativa à tela (no celular, com botão para virar câmera frontal/traseira).
- **Chat da sala** com histórico (últimas 50 mensagens), contador de não lidas e links clicáveis.
- **Reações** (👍 😂 🔥 😮 👏 ❤️) que sobem como bolhas sobre a transmissão.
- Volume individual por transmissão, botão "Ativar som" quando o navegador bloqueia áudio automático.
- Destacar (fixar) uma transmissão, tela cheia com giro para paisagem no celular.
- Indicador ao vivo de resolução, FPS e latência em cada transmissão.
- Prioridade **Fluidez** (jogos) ou **Nitidez** (texto/código) e perfil 480p para internet fraca.
- Tela não apaga enquanto você transmite/assiste (Wake Lock).
- Botão "voltar" do Android fecha painéis em vez de fechar o app.
- Grade de vídeos que calcula sozinha o melhor arranjo para 16:9.

### Correções de bugs da versão anterior
- Quando duas pessoas transmitiam ao mesmo tempo, os candidatos ICE iam para a conexão errada
  (podia dar tela preta). Agora cada mensagem diz a qual conexão pertence.
- Quando alguém parava de transmitir, quem assistia ficava com um quadro preto. Agora some.
- Ao reconectar, ficavam participantes "fantasmas" e conexões antigas. Agora a sessão é limpa e a
  transmissão é retomada automaticamente.
- Servidor com heartbeat (ping a cada 25 s) para derrubar conexões mortas e manter vivas as boas
  atrás do proxy do Render.

## Atualizar no GitHub + Render

1. Substitua os arquivos do seu repositório por estes (mantenha a mesma estrutura de pastas).
2. Faça commit e push. O Render faz o deploy sozinho (Dockerfile + `render.yaml`).
3. Abra a URL `https://...onrender.com` — pronto.

> No plano grátis do Render o servidor "dorme" após ~15 min sem uso; o primeiro acesso depois disso
> demora uns 30–60 s. Isso é do Render, não do app.

## Instalar como app

**Android (Chrome):** abra a URL do Render → toque em "Instalar o app neste dispositivo" na tela
inicial (ou menu ⋮ → *Instalar app*). Vira um ícone na tela inicial e abre em tela cheia.

**PC (Chrome ou Edge):** abra a URL → botão "Instalar o app" na tela inicial, ou o ícone de
instalar na barra de endereço. Aparece no menu Iniciar como um programa.

### Quer um APK de verdade (para a Play Store ou mandar o arquivo)?
1. Com o app já no ar no Render, entre em **https://www.pwabuilder.com** e cole a sua URL.
2. Clique em *Package for stores* → **Android** → baixe o pacote (vem o `.apk`/`.aab` e um
   `assetlinks.json`).
3. Para o app abrir sem barra de endereço, coloque o conteúdo desse `assetlinks.json` na variável
   `ASSETLINKS_JSON` no Render (ou salve o arquivo como `assetlinks.json` na raiz do projeto).
   O servidor já serve em `/.well-known/assetlinks.json`.

## Limite importante no celular

Navegadores de celular (Chrome Android, Safari iPhone) **não permitem transmitir a tela** pela web.
Por isso, no celular o app mostra o botão **Câmera** no lugar de **Tela**. Assistir transmissões,
chat e reações funcionam normalmente. Transmitir a tela do celular exigiria um app nativo Android
com permissão de captura (MediaProjection) — dá para fazer como uma próxima etapa.

## Redes difíceis (TURN)

O vídeo vai direto entre os aparelhos (P2P). Em algumas redes — 4G, CGNAT, Wi-Fi corporativo — a
conexão direta falha e o vídeo fica em "Não foi possível conectar". A solução é um servidor TURN.
Contrate um (Metered.ca tem plano grátis, Cloudflare Calls, Twilio) e preencha no Render:

```
TURN_URLS=turn:seu-servidor:3478,turns:seu-servidor:5349
TURN_USERNAME=...
TURN_CREDENTIAL=...
```

O app busca essa configuração em `/config` automaticamente — não precisa mexer no código.

## Rodar no Windows (teste local)

1. Instale o Node.js 20+.
2. Execute `start.bat` e abra `http://localhost:3000`.

## Estrutura

```
server.js                servidor (Express + WebSocket): sinalização, chat, reações, /config
public/index.html        interface
public/style.css         visual Frutiger Aero
public/app.js            lógica (WebRTC, chat, PWA)
public/sw.js             service worker (instalação/offline). Mude VERSION ao alterar arquivos.
public/manifest.webmanifest
public/icons/            ícones e capturas do app
```

Quando alterar qualquer arquivo de `public/`, aumente `VERSION` no `public/sw.js` para que os apps
instalados peguem a atualização.
