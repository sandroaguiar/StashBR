# Changelog

Todas as mudanças relevantes do StashBR, fork do [StacherQuick](https://github.com/WolvePlex463/StacherQuick) de WolvePlex463. O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e as versões seguem o campo `version` do `extension/manifest.json`.

## [Helper 3.0.1] - 2026-12-04

Só o helper (`host/host.py`) mudou: a extensão continua na 3.0.0, sem nova assinatura da Mozilla.

### Corrigido
- **"Já existia" não aparecia.** Com "Manter a existente", quando o vídeo já estava na pasta, o yt-dlp pulava o download, mas em silêncio (as opções `--print` escondem a mensagem "has already been downloaded"), e o StashBR mostrava "Concluído" como se tivesse baixado de novo. Agora o helper confere a data de criação de cada arquivo: um arquivo criado antes do download começar já existia. O popup volta a mostrar "Já existia: o arquivo anterior foi mantido" e, nas listas, "N arquivos, M já existiam".

## [3.0.0] - 2026-12-03

### Alterado
- **Novo nome: StashBR.** Os créditos ao StacherQuick de WolvePlex463 ficam no README, no CHANGELOG, na descrição da extensão e no LICENSE.
- **Novo ID no Firefox**: `stashbr@sandroaguiar.github.io` (antes `stacherquick@sandro.local`). Para a Mozilla é uma extensão nova; a assinatura das versões anteriores não vale para ela.
- **Nova chave no Chrome/Chromium**: o ID passou a ser `gpjmnpgnhjgljnooacpegjnaccemmnkc`. Antes o fork usava a chave do StacherQuick original e teria o mesmo ID dele.
- **Novo nome do helper**: `com.stashbr.host`, com os arquivos `host/com.stashbr.host.json` e `host/com.stashbr.host.firefox.json`. O StashBR e o StacherQuick original podem ficar instalados no mesmo PC.
- Pastas e arquivos temporários passaram a se chamar `stashbr-…`; o registro do último download agora é `%TEMP%\stashbr-last-download.log`.
- O `setup.ps1` remove os registros antigos `com.stacherquick.host` que apontem para esta mesma pasta, e só esses.
- **A resolução baixada entra no nome dos vídeos**, com o rótulo de qualidade do próprio YouTube: `Título [1080p].mp4`, `Título [720p60].mp4` (60 quadros por segundo). Vale para listas e trechos; o áudio não muda. Como o YouTube, o rótulo usa o lado menor da imagem, então um Short vertical de 360×640 sai `[360p]`. Assim, "Manter o existente" só deixa de baixar quando já existe aquele vídeo naquela resolução, e resoluções diferentes ficam lado a lado.

## [2.4.0] - 2026-12-03

### Adicionado
- Opção **"Se o arquivo já existir"** no popup: manter o existente, substituir pelo novo (`--force-overwrites`) ou salvar como cópia (`nome (2)`, `nome (3)`…). Na cópia, o download vai para uma pasta temporária dentro da pasta de destino e depois é movido com um nome livre, inclusive dentro da subpasta de uma playlist.
- Quando o arquivo já existe e é mantido, o item em **Recentes** mostra "Já existia: o arquivo anterior foi mantido" e a notificação avisa, em vez de um "Concluído" enganoso.
- Registro do último download em `%TEMP%\stacherquick-last-download.log` (renomeado na 3.0.0) (comando usado, saída do yt-dlp e arquivos finais), para diagnosticar problemas.

### Alterado
- **Interface em português do Brasil**: popup, menus do YouTube, menu de botão direito do navegador, notificações, títulos das janelas de escolha de pasta e mensagens de erro do helper. "Stash" passou a ser **Baixar**; "Whole playlist" passou a ser **Lista inteira** nos menus do YouTube e **Baixar a lista inteira** no menu do navegador; "Clip" passou a ser **Trecho**.
- Nome dos arquivos de trecho: `[clip …]` passou a ser `[trecho …]`.

### Corrigido
- **Títulos com acentos** (por exemplo "É"): no Windows o yt-dlp escrevia a saída na página de código antiga (cp1252), e o helper recebia o caminho do arquivo corrompido. Agora o yt-dlp roda com `--encoding utf-8` e `PYTHONIOENCODING=utf-8`. Isso corrige o botão **Abrir** e a opção de cópia para esses títulos.
- A pasta temporária da opção de cópia nunca é apagada se ainda houver um arquivo pronto dentro dela, e os arquivos são movidos a partir do que está no disco, não do caminho informado pelo yt-dlp.
- Texto do status do helper no popup ("StacherQuick\tools" aparecia com um caractere de tabulação).

## [2.3.1] - 2026-12-03

### Adicionado
- Clicar no ícone ou na palavra da linha (**Stash** / **Whole playlist**) baixa direto no formato e na resolução padrão; os botões menores continuam valendo.

### Corrigido
- Barra de rolagem horizontal no popup do Firefox.

## [2.3.0] - 2026-12-03

### Adicionado
- **Escolha de resolução**: melhor disponível, 2160p, 1440p, 1080p, 720p, 480p ou 360p (`-S res:<altura>`).
- **Escolha de formato de vídeo**: MP4, MKV, WEBM e AVI (AVI é reconvertido com `--recode-video avi`).
- O botão de vídeo nos menus do YouTube mostra a escolha atual, por exemplo `MKV 1080p`.
- Submenu **Vídeo em outra resolução** no menu de botão direito do navegador, para um download avulso sem mudar a configuração.
- **Suporte ao Firefox** (140 ou mais novo; 142 a partir da 3.0.0):
  - `manifest.json` com `background.scripts` ao lado de `service_worker` e `browser_specific_settings.gecko` (ID `stacherquick@sandro.local`).
  - `host/com.stacherquick.host.firefox.json` com `allowed_extensions`.
  - `setup.ps1` registra o helper em `HKCU\Software\Mozilla\NativeMessagingHosts`; `uninstall.bat` remove esse registro.
  - Atalhos abrem a tela certa no Firefox (`commands.openShortcutSettings`) e o erro de desconexão é lido de `port.error`.
- O helper envia um sinal a cada 10 s durante o download, para o Firefox não suspender a extensão em etapas longas e silenciosas (junção de faixas, conversão para AVI).

### Alterado
- O tipo de download "mp4" passou a se chamar "video" internamente; pedidos antigos com "mp4" continuam aceitos.
- O MP4 deixou de ficar limitado ao H.264 em 1080p: agora segue a resolução escolhida, preferindo H.264 + AAC quando existe.

## [2.2.0]

Versão original de [WolvePlex463/StacherQuick](https://github.com/WolvePlex463/StacherQuick), base deste fork: downloads em MP4, MP3 e WAV pelos menus do YouTube, playlist inteira, recorte de trecho, pastas fixas ou perguntar sempre, cookies de login, atalho de teclado e atualização do yt-dlp. Somente navegadores Chromium e interface em inglês.
