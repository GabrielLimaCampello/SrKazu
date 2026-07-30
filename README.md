# SrKazu Gold Edge Visualizer

Visualizer web 1920×1080 inspirado em ondas orgânicas douradas nas bordas, glow, partículas, pequenos equalizadores e zoom no kick.

## Uso rápido

1. Extraia o ZIP.
2. Abra `index.html` no Google Chrome ou Microsoft Edge.
3. Clique em **Música**, **Capa** e, opcionalmente, **Fundo**.
4. Ajuste as cores e a sensibilidade.
5. Use **Tela cheia**.
6. Clique em **Gravar WebM** para exportar diretamente, ou capture a tela com OBS.

## Gravar com OBS

- Fonte: Captura de janela ou Navegador.
- Resolução da base: 1920×1080.
- FPS: 60 ou 30.
- Deixe o painel oculto com a tecla `H`.

## Colocar no GitHub Pages

Envie `index.html`, `style.css` e `app.js` para a raiz do repositório. Em Settings → Pages, publique a branch principal pela pasta `/root`.

## Observações

- A gravação interna gera WebM porque é o formato de vídeo mais compatível com gravação via navegador.
- Para MP4, importe o WebM no CapCut/DaVinci Resolve ou converta com FFmpeg:

```bash
ffmpeg -i entrada.webm -c:v libx264 -crf 18 -preset medium -c:a aac -b:a 320k saida.mp4
```

- Arquivos locais não são enviados para servidor; o processamento acontece no navegador.
