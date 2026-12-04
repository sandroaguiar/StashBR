# StashBR

Extensão **não oficial** para o [Stacher7](https://stacher.io): baixe vídeos e áudio do YouTube direto dos menus do próprio YouTube, escolhendo resolução e formato. Funciona no **Firefox** e nos navegadores **Chromium** (Brave, Chrome, Edge, Opera, Vivaldi), no Windows.

O StashBR é um fork do [StacherQuick](https://github.com/WolvePlex463/StacherQuick), de **WolvePlex463**, a quem vão os créditos pelo projeto original: os menus no YouTube, o recorte de trechos, o helper e o setup. Esta versão acrescenta Firefox, escolha de resolução e formato, interface em português e outras mudanças listadas no [CHANGELOG.md](CHANGELOG.md). Não é feito pelos desenvolvedores do Stacher nem tem ligação com eles.

## O que ele faz

- **Baixar** pelo menu ⋮ de qualquer vídeo, miniatura ou Short, pelo menu de botão direito do player, ou pelo botão direito do navegador.
- **Resolução**: melhor disponível, 2160p, 1440p, 1080p, 720p, 480p ou 360p. Se o vídeo não tiver a escolhida, vem a maior abaixo dela.
- **Formato de vídeo**: MP4, MKV, WEBM ou AVI. **Áudio**: MP3 ou WAV.
- **Lista inteira**: baixa uma playlist completa numa subpasta com o nome dela.
- **Trecho**: recorte uma parte do vídeo arrastando as alças na barra do próprio player.
- **Nome dos vídeos com a resolução baixada**, no rótulo do YouTube: `Título [1080p].mp4`, ou `[720p60]` em vídeos de 60 quadros por segundo.
- **Arquivo repetido** (mesmo nome, inclusive a resolução): manter o existente, substituir, ou salvar como cópia `nome (2)`.
- **Pastas**: uma pasta fixa para vídeo (e outra opcional para áudio), ou perguntar a cada download.
- **Cookies de login** (Firefox, navegadores Chromium ou um cookies.txt) para vídeos com restrição de idade ou só para membros, usados só quando o vídeo exige.
- Andamento, cancelar, tentar de novo, abrir o arquivo, mostrar na pasta, mensagens de erro em português e atualização do yt-dlp com um clique.
- Atalho **Alt+Shift+D**: baixa o vídeo aberto no último formato usado.

## Como funciona

Uma extensão de navegador não pode executar programas. Por isso o StashBR tem duas partes:

1. a **extensão** (pasta `extension`), que coloca os botões no YouTube;
2. um pequeno **helper** em Python (`host\host.py`), registrado no Windows como *native messaging host*. A extensão manda para ele o link e as opções; ele roda o **yt-dlp** e o **ffmpeg**.

O helper usa o yt-dlp e o ffmpeg do Stacher7 (`%USERPROFILE%\.stacher`), depois os da pasta `tools`, depois os do PATH. Nada é enviado a lugar nenhum além do YouTube e, na verificação de versão do yt-dlp, do GitHub.

## Requisitos

- Windows 10 ou 11.
- **Python 3** com tcl/tk (vem marcado por padrão no instalador do [python.org](https://www.python.org/downloads/)).
- **Stacher7** instalado e aberto pelo menos uma vez, para ele baixar o yt-dlp e o ffmpeg. Sem o Stacher7, o `setup.bat` oferece baixar yt-dlp, ffmpeg e deno para a pasta `tools` (cerca de 150 MB).
- **Firefox 142 ou mais novo**, ou um navegador Chromium.

## Instalação

1. Instale o Python 3 e o Stacher7 (veja Requisitos).
2. Baixe este repositório e descompacte num lugar fixo, por exemplo `Documentos\StashBR`.
3. Dê um duplo clique em **`setup.bat`**. Ele grava o `host\host.bat` com o caminho do seu Python e registra o helper para o Firefox e para os navegadores Chromium (só no seu usuário, sem precisar de administrador).
4. Instale a extensão:
   - **Firefox**: o Firefox só mantém extensões assinadas pela Mozilla. Use o `.xpi` assinado (veja [Firefox](#firefox)) e arraste-o para uma janela do Firefox.
   - **Chromium**: abra `brave://extensions` (ou `chrome://`, `edge://`), ligue o **Modo do desenvolvedor**, clique em **Carregar sem compactação** e escolha a pasta `extension`.
5. Clique no ícone do StashBR: a bolinha deve ficar **verde**. Escolha a pasta, a resolução e o formato.

Mudou a pasta de lugar ou atualizou o Python para outra versão? Rode o `setup.bat` de novo.

## Firefox

- ID da extensão: `stashbr@sandroaguiar.github.io`. O helper do Firefox é registrado em `HKCU\Software\Mozilla\NativeMessagingHosts\com.stashbr.host`, apontando para `host\com.stashbr.host.firefox.json`.
- **Teste rápido** (some ao fechar o Firefox): `about:debugging#/runtime/this-firefox` → **Carregar extensão temporária…** → `extension\manifest.json`.
- **Instalação definitiva**: assine a extensão como não listada (gratuito e privado, não é publicada). Em [addons.mozilla.org/developers](https://addons.mozilla.org/developers/), envie um zip com o conteúdo da pasta `extension` (sem o campo `key` do `manifest.json`, que é só do Chrome), escolha **Faça você mesmo** e responda **Não** sobre código-fonte gerado. Quando a Mozilla aprovar, baixe o `.xpi` e arraste para o Firefox.
- Se você assinar com outro ID, troque-o também em `allowed_extensions` no `host\com.stashbr.host.firefox.json`.
- Atalho no Firefox: `about:addons` → engrenagem → **Gerenciar atalhos de extensões**.

## Formatos de vídeo

`-S res:<altura>` faz o yt-dlp pegar a maior resolução que não passe da escolhida.

| Formato | Opções do yt-dlp | Observação |
| --- | --- | --- |
| MP4 | `-f bv*+ba/b -S res:H,vcodec:h264,acodec:aac` | H.264 + AAC quando existe. O YouTube não tem H.264 acima de 1080p, então 1440p e 4K vêm em VP9/AV1 dentro do MP4. |
| MKV | `-f bv*+ba/b -S res:H` | Melhor qualidade, sem conversão. |
| WEBM | `-f bv*[ext=webm]+ba[ext=webm]/bv*+ba/b -S res:H,vcodec:vp9,acodec:opus` | Formato do próprio YouTube. |
| AVI | como MP4, depois `--recode-video avi` | Reconverte o vídeo: lento e com alguma perda. |

## Solução de problemas

| Sintoma | O que fazer |
| --- | --- |
| Bolinha vermelha, "Helper inacessível" | Rode o `setup.bat` de novo. |
| "o yt-dlp/ffmpeg não foi encontrado" | Abra o Stacher7 uma vez, ou rode o `setup.bat` e aceite baixar para `tools`. |
| Erro 403 ou verificação anti-robô | Clique em **Atualizar** (yt-dlp) no popup. |
| Vídeo com restrição de idade ou só para membros | **Cookies de login** → Firefox, ou um cookies.txt. Navegadores Chromium criptografam os cookies no Windows e costumam falhar enquanto estão abertos. |
| Menus do YouTube sem os botões | Recarregue a aba (F5). |
| Outro problema num download | Veja o registro do último download em `%TEMP%\stashbr-last-download.log`. |

## Chrome, Brave e Edge

O `manifest.json` tem uma chave pública (`key`) que fixa o ID da extensão no Chromium em `gpjmnpgnhjgljnooacpegjnaccemmnkc`, o mesmo liberado em `host\com.stashbr.host.json`. Assim a extensão carregada sem compactação fala com o helper em qualquer PC. O StashBR e o StacherQuick original podem ficar instalados juntos: cada um tem seu próprio ID e seu próprio helper.

## Desinstalar

Rode **`uninstall.bat`** (remove os registros do StashBR no Firefox e no Chromium), remova a extensão do navegador e apague a pasta.

## Aviso

Baixe apenas o que você tem direito de baixar.

## Licença

MIT. Veja [LICENSE](LICENSE).
