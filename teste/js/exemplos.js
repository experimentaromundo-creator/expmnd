// Conteúdo inventado, só para testar as telas. Nada daqui é rota, data ou reunião de verdade:
// o repositório é público, e o conteúdo real fica no banco protegido por login.
export const EXEMPLOS = {
  expedicao: 'Expedição de exemplo',
  destinos: [
    {
      id: 'mirante', etapa: 'Etapa 1', nome: 'Mirante do Exemplo', quando: 'Dia 1', trecho: 'Cidade A até o Mirante', km: 40, tempo: '50 min', situacao: 'passou',
      pergunta: 'Dá para chegar antes do nascer do sol?',
      falar: ['Texto de exemplo: um fato conferido sobre o lugar.'], fonte: 'fonte de exemplo',
      viver: ['Tomar o café olhando a vista.'], saida: 'A próxima parada tem serra, e o tempo está fechando.',
      abertura: 'O carro chegando ainda no escuro.', gravar: ['Farol acendendo na estrada.', 'Plano aberto e parado de 10 s.'],
      reel: { gancho: 'Acordamos às 4 da manhã por causa disto.', ideia: 'Escuro, estrada, sol nascendo.' }, recordacao: 'A garrafa de café no capô.',
    },
    {
      id: 'serra', etapa: 'Etapa 1', nome: 'Serra do Exemplo', quando: 'Dias 2 e 3', trecho: 'Cidade A até a Vila do Exemplo', km: 180, tempo: '3h20', situacao: 'pronta', proximo: true,
      pergunta: 'O carro desce a serra inteira na chuva sem susto?',
      confirmar: ['Condição da estrada no dia, no órgão oficial.', 'Horário da portaria do parque.'],
      falar: ['Texto de exemplo: quando a estrada foi aberta.', 'Texto de exemplo: por que ela é importante para a região.', 'Texto de exemplo: o que mudou nos últimos anos.'], fonte: 'fonte de exemplo',
      viver: ['Descer devagar, com a janela aberta.', 'Parar no meio da mata e ouvir o silêncio.'],
      evitar: ['Bloco longo sem fala. Um momento por parada, até 60 s.'],
      saida: 'Agora falta saber se a estrada de terra está aberta.',
      abertura: 'A primeira curva fechada, com a dúvida real do dia dita em voz alta.',
      gravar: ['Câmera no capô nas curvas.', 'Parada no mirante: plano aberto e parado de 10 s, do tripé.', 'Placa da entrada da serra, em close.', 'Reação de quem está no banco do lado.', 'Chegada na vila, com o carro no quadro.'],
      reel: { gancho: 'A serra que quase ninguém coloca no roteiro.', ideia: 'Câmera no capô e texto de tela com o nome do lugar.' },
      recordacao: 'A janela aberta e a música tocando baixo.',
    },
    { id: 'vila', etapa: 'Etapa 1', nome: 'Vila do Exemplo', quando: 'Dia 4', trecho: 'Bate-volta curto', km: 25, tempo: '40 min', situacao: 'pronta',
      pergunta: 'O que esta vila tem que não aparece no mapa?', confirmar: ['Dia de funcionamento do mercado.'],
      falar: ['Texto de exemplo: o prato típico, contado por um morador.'], fonte: 'fonte de exemplo', viver: ['Provar o prato e reagir de verdade.'],
      evitar: ['Passeio longo sem uma pergunta aberta.'], saida: 'Amanhã a gente sai cedo, e o próximo posto fica longe.',
      abertura: 'O primeiro garfo, antes da reação.', gravar: ['Fachada do mercado.', 'Preço na placa, em close.', 'A resposta do morador.'],
      reel: { gancho: 'Pagamos quanto por este almoço?', ideia: 'Prato, preço na tela, reação.' }, recordacao: 'A rua vazia depois do almoço.' },
    { id: 'praia', etapa: 'Etapa 2', nome: 'Praia do Exemplo', quando: 'Dia 5', trecho: 'Vila do Exemplo até a praia', km: 210, tempo: '3h', situacao: 'fazer' },
    { id: 'deserto', etapa: 'Etapa 2', nome: 'Deserto do Exemplo', quando: 'Dias 6 e 7', trecho: 'Praia até o deserto', km: 390, tempo: '5h30', situacao: 'fazer' },
    { id: 'fronteira', etapa: 'Etapa 3', nome: 'Fronteira do Exemplo', quando: 'Dia 8', trecho: 'Deserto até a aduana', km: 120, tempo: '2h', situacao: 'fazer' },
  ],
  pdis: [
    { id: 'p1', destino: 'serra', categoria: 'mirante', nome: 'Mirante de exemplo', quando: 'Dia 2', lon: -47.905, lat: -15.775, gravar: 'Câmera no capô nas curvas e um plano aberto de 10 s.', reel: 'A serra que quase ninguém coloca no roteiro.' },
    { id: 'p2', destino: 'serra', categoria: 'posto', nome: 'Posto de exemplo', quando: 'Dia 2', lon: -47.885, lat: -15.79, gravar: 'Preço do litro na bomba e o tanque enchendo.', reel: '' },
    { id: 'p3', destino: 'vila', categoria: 'restaurante', nome: 'Restaurante de exemplo', quando: 'Dia 4', lon: -47.875, lat: -15.808, gravar: 'O prato chegando, o preço e a reação.', reel: 'Pagamos quanto por este almoço?' },
    { id: 'p4', destino: 'praia', categoria: 'camping', nome: 'Camping de exemplo', quando: 'Dia 5', lon: -47.925, lat: -15.805, gravar: 'Barraca abrindo, com cronômetro na tela.', reel: '' },
  ],
  visitados: [
    { id: 'ex-v1', tipo: 'pdi', categoria: 'atracao', nome: 'Lugar visitado de exemplo', comentario: 'Assim aparece um PDI que vocês já registraram.', nota: 5, lon: -47.915, lat: -15.79, t: 1735689600000 },
    { id: 'ex-v2', tipo: 'pdi', categoria: 'estacionamento', nome: 'Parada de exemplo', comentario: 'Comentário de exemplo.', nota: 4, lon: -47.892, lat: -15.812, t: 1735689600000 },
  ],
  pacote: ['Chegada', 'Fala para a câmera', 'Detalhes', 'Momento real', 'Estrada em primeira pessoa', 'Noite', 'Gasto do dia na tela', 'Pergunta para o público'],
  reunioes: [
    { id: 'r2', titulo: 'Reunião de exemplo 2', resultado: 'Texto de exemplo: o que melhorou, o que piorou e o porquê.', decidido: ['Decisão de exemplo A, com prazo.', 'Decisão de exemplo B, com prazo.'], plano: ['Roteirista: tarefa de exemplo.', 'Edição: tarefa de exemplo.', 'Publicação: tarefa de exemplo.'] },
    { id: 'r1', titulo: 'Reunião de exemplo 1', resultado: 'Texto de exemplo do resumo anterior.', decidido: ['Decisão de exemplo C, com prazo.'], plano: ['Expedição: tarefa de exemplo.'] },
  ],
  decisoes: [
    { texto: 'Decisão de exemplo A.', quando: 'Reunião de exemplo 2' },
    { texto: 'Decisão de exemplo B.', quando: 'Reunião de exemplo 2' },
    { texto: 'Decisão de exemplo C.', quando: 'Reunião de exemplo 1' },
  ],
};
