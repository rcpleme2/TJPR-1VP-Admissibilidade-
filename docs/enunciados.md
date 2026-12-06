# Enunciados da 1ª VP: importação, edição e sugestão nos exames

A base de enunciados reúne **grupos** (matérias), **enunciados** (o entendimento, cada um num grupo) e **decisões**
(cada uma num grupo, ligada aos enunciados que aplica). Fica na nuvem, compartilhada pela equipe, e é aberta pelo botão
**Enunciados** do cabeçalho.

## Como pedir o arquivo à IA que processou as decisões

Na mesma conversa (ou ferramenta) em que os enunciados foram produzidos, envie exatamente o texto abaixo. Ele também
está no sistema, em Enunciados › "Como gerar o arquivo" (com botão para copiar e um modelo para baixar).

```text
Gere um único arquivo JSON, sem nenhum texto antes ou depois, com os grupos, enunciados e decisões que você processou, exatamente neste formato:

{
  "formato": "tjpr-1vp-enunciados",
  "versao": 1,
  "grupos": [
    { "id": "G01", "nome": "Nome curto do grupo (matéria)", "descricao": "O que reúne as decisões deste grupo", "materia": "Ex.: Direito do consumidor" }
  ],
  "enunciados": [
    {
      "id": "E01",
      "grupo_id": "G01",
      "numero": "1",
      "texto": "Texto integral do enunciado",
      "tipo_recurso": "RESP",
      "efeito": "INADMITIR",
      "fundamentos": ["Súmula 7/STJ", "art. 1.030, V, do CPC"],
      "palavras_chave": ["reexame de provas", "dano moral"],
      "situacao": "ATIVO",
      "observacoes": null
    }
  ],
  "decisoes": [
    {
      "id": "D001",
      "processo": "0001234-56.2024.8.16.0001",
      "data": "2026-05-10",
      "tipo_recurso": "RESP",
      "resultado": "Inadmitido",
      "grupo_id": "G01",
      "enunciados_ids": ["E01"],
      "resumo": "Resumo de 1 a 3 frases do que a decisão resolveu",
      "trecho": "Trecho literal da decisão que aplica o enunciado",
      "arquivo": "Nome do arquivo de origem da decisão"
    }
  ]
}

Regras obrigatórias:
1. Identificadores: grupos G01, G02…; enunciados E01, E02…; decisões D001, D002… Cada id é único e nunca muda; use os mesmos ids em todas as partes do trabalho.
2. Cada enunciado tem exatamente um grupo_id, que precisa existir em "grupos".
3. Cada decisão tem exatamente um grupo_id (existente) e, em enunciados_ids, os ids de todos os enunciados que ela aplica (pode ser lista vazia). Não invente relações: só ligue uma decisão a um enunciado se ela de fato o aplica.
4. tipo_recurso do enunciado: "RESP", "RE" ou "AMBOS"; da decisão: "RESP" ou "RE" (ou null se não souber).
5. efeito: "INADMITIR", "NEGAR_SEGUIMENTO", "SOBRESTAR", "RETRATACAO", "ADMITIR" ou "OUTRO".
6. situacao: "ATIVO" ou "SUPERADO".
7. data no formato AAAA-MM-DD, ou null. Campos sem informação: null (não omita os campos obrigatórios id, nome, grupo_id e texto).
8. fundamentos: dispositivos, súmulas e temas como aparecem nas decisões (ex.: "Súmula 7/STJ", "Tema 1.076/STJ", "art. 489, § 1º, do CPC").
9. palavras_chave: 3 a 10 expressões curtas que identificam a matéria do enunciado; elas são usadas para sugerir o enunciado em casos novos.
10. Não abrevie nem resuma o texto dos enunciados; o trecho da decisão deve ser literal.

Se o conteúdo não couber numa resposta, divida em partes, cada uma um JSON completo e válido no mesmo formato: a parte 1 com todos os grupos e enunciados (e decisões até onde couber); as demais só com "decisoes", continuando a numeração. Diga apenas "PARTE n DE m" fora do JSON, na linha anterior.
```

Salve a resposta como `.json` (ou `.txt`: o sistema ignora o texto em volta do JSON e as cercas de código) e importe.

## Importação

- O sistema confere cada item (campos, formatos, ids repetidos) e as **relações**: grupo de cada enunciado e de cada
  decisão, e enunciados citados por cada decisão. Com qualquer erro, **nada é gravado** e a lista de erros aponta o id
  do item para corrigir na origem.
- Avisos não impedem a importação: grupo sem enunciado, enunciado sem decisão, decisão que aplica enunciado de outro grupo.
- **Mesclar** inclui os novos e atualiza os de mesmo id (use para as partes de um mesmo trabalho, na ordem).
  **Substituir tudo** troca a base inteira (só administradores).
- **Exportar** gera o mesmo formato: dá para editar fora e importar de novo sem perder as relações.

## Edição

Qualquer usuário cria e edita grupos, enunciados e decisões, e exclui decisões. Excluir grupos e enunciados é de
administradores. Mudar o id de um grupo ou enunciado atualiza as relações; excluir um enunciado mantém as decisões, sem
a ligação; um grupo só é excluído vazio.

## Enunciado aplicável em cada exame novo

No resultado do exame (aba Decisão), o quadro **Enunciados da 1ª VP** mostra, por capítulo, até três enunciados ativos
que correspondem a ele, com o motivo: súmulas, temas e artigos específicos em comum (os genéricos da admissibilidade,
como o art. 1.030 do CPC, não contam), palavras-chave do enunciado presentes no capítulo e termos em comum. Enunciados
de REsp não são sugeridos para RE (e vice-versa), nem os superados. A sugestão é feita por código, sem custo de IA.

"Aplica-se" vincula o enunciado ao capítulo (fica no registro do exame, com nome e data) e, havendo número do processo,
inclui a decisão na base, ligada ao enunciado e ao grupo dele (origem "sistema"). "Desvincular" desfaz as duas coisas.

As palavras-chave são o que mais melhora a sugestão: prefira expressões que aparecem na descrição da questão
("fraude bancária", "honorários por equidade") a termos genéricos.
