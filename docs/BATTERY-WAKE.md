# Recuperação da bateria após repouso

O receptor Redragon 3554:F5D5 pode responder ao comando 03 como offline enquanto o mouse desperta. Nesse intervalo o comando 04 não retorna bateria. Uma consulta regular a cada minuto podia perder o período em que o mouse estava ativo.

O motor usa o timestamp de última entrada da sessão, consultado pelo timer existente de um segundo. Quando há um mouse sem leitura, atividade dispara uma consulta após 250 ms e o acompanhamento já existente de reconexão. O disparo por atividade tem intervalo mínimo de dez segundos; com bateria válida, nenhuma consulta extra é feita. Não são capturadas teclas, coordenadas ou conteúdo de entrada.

O receptor Redragon offline também permanece no inventário interno quando o aplicativo inicia com o mouse dormindo. Ele não é apresentado como conectado e sua porcentagem continua desconhecida até uma resposta válida. Não se converte tensão em porcentagem e não se publica uma leitura antiga como atual.

Validação: testes de política cobrem inatividade, leitura válida, limite de frequência e rollover do relógio Windows. Teste do driver cobre descoberta offline, resposta real de 100% / 4270 mV, timeout e checksum inválido. Validação física concluída no receptor 3554:F5D5: o motor recuperou uma leitura real de 100% após o mouse despertar, e o usuário confirmou a porcentagem na barra principal.
