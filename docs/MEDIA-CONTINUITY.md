# Continuidade da mídia

A parte compacta da ilha preserva a última capa, título e artista enquanto a ilha está aberta, mesmo que o Windows deixe de informar uma sessão de mídia. Pausar não remove mais a mídia após cinco segundos.

Quando a sessão some ou retorna sem título, o painel apresenta "Sem atualização do Windows". A animação de reprodução e o avanço do tempo param, e os comandos da sessão indisponível não são enviados a outro aplicativo. O painel permite ocultar a mídia lembrada.

Uma nova leitura válida substitui automaticamente o conteúdo lembrado. Capas omitidas só são reutilizadas quando fonte, título e artista coincidem. Alertas de agentes continuam tendo prioridade. As opções de desativar mídia e de não mostrar mídia compacta continuam respeitadas.

A retenção é em memória, sem guardar histórico ou capas no disco; ela não sobrevive ao encerramento da ilha. A reprodução de áudio continua sob responsabilidade do aplicativo de origem.

Validação: `bun test scripts/tests/media-continuity.test.ts`, compilação TypeScript/Vite e compilação Tauri para Windows.
