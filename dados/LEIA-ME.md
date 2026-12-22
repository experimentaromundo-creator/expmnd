# Base de radares

`radares.json` junta os radares fixos de cinco países:

- Brasil: projeto [Pardal](https://github.com/murkiriel/pardal) (dados abertos de ANTT, DNIT, PRF, Inmetro, DERs, Detrans e prefeituras com o OpenStreetMap), mais as listas do DER-ES e do DER-RJ.
- Argentina: [ANSV](https://www.argentina.gob.ar/seguridadvial), radares autorizados (CC BY 4.0), mais o OpenStreetMap.
- Uruguai: MTOP, camada `radares_rutas`, mais o OpenStreetMap.
- Chile e Paraguai: só o OpenStreetMap.

Licença: [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). © colaboradores do OpenStreetMap e as fontes acima.

O que mudou em relação aos originais: saíram os detectores que só multam avanço de sinal nas listas brasileiras, os campos foram compactados, pontos repetidos viraram um só e o fim de cada trecho de velocidade média virou um ponto próprio. As listas do DER-ES e do DER-RJ trazem só rodovia e quilômetro: a posição foi calculada entre marcos quilométricos do OpenStreetMap e é aproximada (erro típico de até 200 m). Trechos sem marcos ficaram de fora.

Radar móvel não está na base. Não é fonte oficial: a placa da via sempre vale mais que o aplicativo.
