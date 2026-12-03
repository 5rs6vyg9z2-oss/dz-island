# Adaptação a vários monitores

A ilha e o dock oferecem os modos todos, principal e específico. Novas instalações usam todos por padrão; escolhas explícitas continuam respeitadas. Neste computador, ilha e dock foram configurados em todos.

A tela principal mantém o conteúdo completo. Nas secundárias, a ilha fechada mostra uma versão compacta; capas e sessões de mídia são acompanhadas apenas quando o painel secundário está aberto.

Além dos eventos do Windows, uma verificação leve a cada dois segundos compara nome, posição, resolução, escala e monitor principal. Uma mudança precisa aparecer em duas consultas consecutivas. Consultas temporariamente vazias não removem as janelas. Janelas secundárias ausentes podem ser recriadas automaticamente.

O posicionamento usa coordenadas físicas, inclusive negativas, e preserva o modo fixo/automático ao mudar a escala. O redimensionamento do painel aberto é reaplicado após a reorganização.

Validação local: quatro testes de topologia, compilação TypeScript/Vite/Tauri, diagnóstico com três monitores e três janelas de ilha/dock. Configuração observada: principal 1920x1080 em 0,0; vertical 1080x1920 em 1920,-232; esquerda 1920x1080 em -1920,-499. As três telas estavam em escala 100%; mudanças de escala foram cobertas por testes de topologia, sem alterar as configurações de vídeo do usuário.
