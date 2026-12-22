import { dataBr } from '../../shared/datas';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ROTULO_PROVIDENCIA,
  ROTULO_RESULTADO_CAPITULO,
  ROTULO_SITUACAO,
  ROTULO_STATUS_VERIFICACAO,
  ROTULO_TIPO_RECURSO,
  semMarcadores,
  type Providencia,
  type ResultadoAgente,
} from '../../shared/agente';

type RGB = [number, number, number];
const TINTA: RGB = [24, 32, 44];
const TINTA_2: RGB = [70, 80, 98];
const TINTA_3: RGB = [104, 113, 132];
const LINHA: RGB = [214, 218, 224];
const TOGA: RGB = [31, 53, 87];
const OK: RGB = [43, 100, 73];
const ATENCAO: RGB = [133, 89, 11];
const OBICE: RGB = [140, 42, 42];
const ATENCAO_FUNDO: RGB = [251, 244, 227];

const M = { esq: 22, dir: 22, topo: 24, base: 22 };
const corProv = (p: Providencia): RGB => (p === 'INDEFINIDO' || p === 'SOBRESTAR' || p === 'RETRATACAO' ? ATENCAO : p.startsWith('ADMITIR') ? OK : OBICE);

export interface OpcoesPdfAgente {
  assessorName?: string;
  incluirMinuta?: boolean;
  incluirFontes?: boolean;
}

/** Nota do exame de admissibilidade no formato do agente (providências, capítulos, destaques, minuta e fontes). */
export function gerarPdfAgente(d: ResultadoAgente, o: OpcoesPdfAgente = {}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const larg = W - M.esq - M.dir;
  const limite = H - M.base;
  let y = M.topo;
  const numero = d.analise.ficha?.numero_processo || 'sem número informado';

  const fonte = (f: 'helvetica' | 'times', e: 'normal' | 'bold' | 'italic', t: number, c: RGB = TINTA) => {
    doc.setFont(f, e);
    doc.setFontSize(t);
    doc.setTextColor(...c);
  };
  const novaPagina = () => {
    doc.addPage();
    y = M.topo;
  };
  const garantir = (mm: number) => y + mm > limite && novaPagina();
  const filete = (yy: number, c: RGB = LINHA) => {
    doc.setDrawColor(...c);
    doc.setLineWidth(0.2);
    doc.line(M.esq, yy, W - M.dir, yy);
  };
  const texto = (t: string, entrelinha: number, justificar = false, x = M.esq, w = larg) => {
    for (const par of t.split(/\n/)) {
      if (!par.trim()) {
        y += entrelinha * 0.6;
        continue;
      }
      const ls = doc.splitTextToSize(par.trim(), w) as string[];
      ls.forEach((l, i) => {
        if (y > limite) novaPagina();
        if (justificar && i < ls.length - 1) doc.text([l, ''], x, y, { align: 'justify', maxWidth: w });
        else doc.text(l, x, y);
        y += entrelinha;
      });
      y += entrelinha * 0.35;
    }
  };

  // cabeçalho e título
  fonte('helvetica', 'normal', 7.5, TINTA_2);
  doc.text('TRIBUNAL DE JUSTIÇA DO ESTADO DO PARANÁ', M.esq, y, { charSpace: 0.3 });
  fonte('helvetica', 'normal', 8, TINTA_3);
  doc.text('1ª Vice-Presidência', M.esq, y + 4.2);
  doc.text(dataBr(new Date()), W - M.dir, y, { align: 'right' });
  y += 8;
  filete(y, [160, 167, 178]);
  y += 13;
  fonte('times', 'bold', 18, TOGA);
  doc.text('Exame de admissibilidade', M.esq, y);
  y += 7;
  fonte('times', 'normal', 11.5, TINTA_2);
  doc.text(`Processo ${numero}${d.analise.ficha?.orgao_julgador ? `, ${d.analise.ficha.orgao_julgador}` : ''}`, M.esq, y);
  y += 8;
  const s = d.consolidacao.situacao;
  fonte('helvetica', 'bold', 9.5, s === 'PRONTO_PARA_REVISAO' ? OK : s === 'BLOQUEADO' ? OBICE : ATENCAO);
  doc.text(`Situação: ${ROTULO_SITUACAO[s]}`, M.esq, y);
  y += 4.5;
  fonte('helvetica', 'normal', 8.5, TINTA_3);
  doc.text(d.pesquisaWeb ? 'Fontes pesquisadas nos sites oficiais e conferidas por um verificador independente.' : 'Sem pesquisa nas fontes oficiais nesta análise.', M.esq, y);
  y += 6;

  // por recurso
  for (const r of d.analise.recursos) {
    const c = d.consolidacao.recursos.find((x) => x.recurso_id === r.id);
    const prov = c?.providencia ?? r.providencia;
    garantir(30);
    y += 5;
    fonte('times', 'bold', 12.5, TOGA);
    doc.text(`${ROTULO_TIPO_RECURSO[r.tipo]}${r.recorrente ? ` (${r.recorrente})` : ''}`, M.esq, y);
    y += 6;
    fonte('times', 'bold', 12, corProv(prov));
    doc.text(`Resultado final: ${ROTULO_PROVIDENCIA[prov]}${c?.manual ? ' (definido pelo assessor)' : ''}`, M.esq, y);
    y += 5;
    const classif = d.verificacao?.providencias.find((p) => p.recurso_id === r.id);
    const manual = d.resolucoes?.providencias[r.id];
    fonte('helvetica', 'normal', 8.5, TINTA_2);
    const linhas = [
      `Analista: ${ROTULO_PROVIDENCIA[r.providencia]}.`,
      `Verificador: ${classif ? `${classif.classificacao === 'SUSTENTADA' ? 'concorda' : classif.classificacao === 'NAO_SUSTENTADA' ? 'discorda' : 'discorda em parte'}. Fundamentos: ${classif.motivo}` : 'sem resposta'}.`,
      ...(manual ? [`Decisão manual de ${manual.por}${manual.nota ? `: ${manual.nota}` : ''}.`] : []),
    ];
    for (const l of linhas) {
      const ls = doc.splitTextToSize(l, larg) as string[];
      garantir(ls.length * 4);
      doc.text(ls, M.esq, y);
      y += ls.length * 4;
    }
    y += 1;
    autoTable(doc, {
      startY: y + 1,
      head: [['Capítulo', 'Resultado', 'Fundamentos']],
      body: r.capitulos.map((cap) => {
        const res = c?.capitulos.find((x) => x.id === cap.id)?.resultado ?? cap.resultado;
        const fund = [cap.tese_aplicada ? `Tese: ${cap.tese_aplicada}` : '', ...(cap.obices ?? []).map((ob) => `Óbice: ${ob.descricao}${ob.fundamento_legal ? ` (${ob.fundamento_legal})` : ''}`)].filter(Boolean).join('\n');
        return [`${cap.questao}${cap.dispositivos_indicados?.length ? `\n${cap.dispositivos_indicados.join('; ')}` : ''}`, ROTULO_RESULTADO_CAPITULO[res], fund || '—'];
      }),
      theme: 'plain',
      margin: { left: M.esq, right: M.dir, top: M.topo, bottom: M.base },
      styles: { font: 'helvetica', fontSize: 8.5, textColor: TINTA, cellPadding: { top: 2, bottom: 2.2, left: 0, right: 3 }, valign: 'top', overflow: 'linebreak' },
      headStyles: { fontSize: 7.5, textColor: TINTA_3, fontStyle: 'normal' },
      columnStyles: { 0: { cellWidth: 70 }, 1: { cellWidth: 30 } },
      didDrawCell: (cell) => {
        if (cell.column.index === 0) filete(cell.cell.y + cell.cell.height, LINHA);
      },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
  }

  // destaques
  const abertas = d.consolidacao.destaques.filter((x) => !x.resolvido);
  if (abertas.length) {
    fonte('helvetica', 'normal', 9, TINTA);
    const blocos = abertas.slice(0, 30).map((t) => doc.splitTextToSize(t.texto, larg - 14) as string[]);
    const altura = 12 + blocos.reduce((n, ls) => n + ls.length * 4.3 + 1.2, 0);
    garantir(Math.min(altura, limite - M.topo) + 4);
    y += 5;
    doc.setFillColor(...ATENCAO_FUNDO);
    doc.rect(M.esq, y - 5, larg, altura, 'F');
    doc.setFillColor(...ATENCAO);
    doc.rect(M.esq, y - 5, 0.9, altura, 'F');
    fonte('helvetica', 'bold', 9.5, ATENCAO);
    doc.text('Inconsistências não resolvidas', M.esq + 5, y + 1);
    y += 7.5;
    for (const ls of blocos) {
      if (y + ls.length * 4.3 > limite) novaPagina();
      fonte('helvetica', 'normal', 9, TINTA);
      doc.text(ls, M.esq + 6, y);
      y += ls.length * 4.3 + 1.2;
    }
    y += 3;
  }

  // assinatura
  garantir(34);
  y += 8;
  fonte('times', 'normal', 11.5);
  doc.text(`Curitiba, ${new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })}.`, M.esq, y);
  y += 17;
  filete(y - 4.5, [160, 167, 178]);
  if (o.assessorName?.trim()) {
    doc.text(o.assessorName.trim(), M.esq, y);
    y += 4.8;
  }
  fonte('helvetica', 'normal', 8.5, TINTA_3);
  doc.text('Assessoria da 1ª Vice-Presidência', M.esq, y);

  // minuta
  if (o.incluirMinuta !== false) {
    novaPagina();
    fonte('times', 'bold', 14, TOGA);
    doc.text('Anexo I. Minuta da decisão', M.esq, y);
    y += 9;
    if (d.analise.minuta.ementa) {
      fonte('times', 'italic', 10, TINTA_2);
      texto(d.analise.minuta.ementa, 4.6, true, M.esq + larg * 0.35, larg * 0.65);
      y += 3;
    }
    fonte('times', 'normal', 11);
    // as fontes padrão do PDF não têm o símbolo ⚠
    texto(semMarcadores(d.minutaEditada ?? d.consolidacao.minuta).replace(/⚠\s?/g, '(!) '), 5.3, true);
  }

  // fontes
  if (o.incluirFontes !== false && d.analise.afirmacoes.length) {
    novaPagina();
    fonte('times', 'bold', 14, TOGA);
    doc.text('Anexo II. Fontes das afirmações', M.esq, y);
    y += 6;
    const verif = new Map((d.verificacao?.afirmacoes ?? []).map((v) => [v.id, v]));
    autoTable(doc, {
      startY: y,
      head: [['', 'Afirmação e origem', 'Situação']],
      body: d.analise.afirmacoes.map((a) => {
        const e = d.consolidacao.afirmacoes[a.id];
        const v = verif.get(a.id);
        const origem = a.tipo_origem === 'AUTOS' ? `Autos: ${a.autos?.documento ?? ''}${a.autos?.localizacao ? `, ${a.autos.localizacao}` : ''}` : (a.web?.url ?? 'sem endereço');
        return [
          a.id,
          `${a.texto}\n${origem}`,
          `${e?.utilizavel ? 'Utilizável' : e?.destaque === 'removida' ? 'Descartada' : 'Não confirmada'}${v ? `\n${ROTULO_STATUS_VERIFICACAO[v.status]}` : ''}`,
        ];
      }),
      theme: 'plain',
      margin: { left: M.esq, right: M.dir, top: M.topo, bottom: M.base },
      styles: { font: 'helvetica', fontSize: 7.8, textColor: TINTA, cellPadding: { top: 1.8, bottom: 2, left: 0, right: 3 }, valign: 'top', overflow: 'linebreak' },
      headStyles: { fontSize: 7.5, textColor: TINTA_3, fontStyle: 'normal' },
      columnStyles: { 0: { cellWidth: 12 }, 2: { cellWidth: 32 } },
      didDrawCell: (cell) => {
        if (cell.column.index === 0) filete(cell.cell.y + cell.cell.height, LINHA);
      },
    });
  }

  // cabeçalho corrido e rodapé
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    if (i > 1) {
      fonte('helvetica', 'normal', 7.5, TINTA_3);
      doc.text('Exame de admissibilidade', M.esq, 13);
      doc.text(numero, W - M.dir, 13, { align: 'right' });
      filete(15);
    }
    fonte('helvetica', 'normal', 7.5, TINTA_3);
    doc.text('Rascunho elaborado com auxílio de IA, sujeito à revisão do assessor e do Desembargador.', M.esq, H - 11);
    doc.text(`${i} de ${total}`, W - M.dir, H - 11, { align: 'right' });
  }
  return doc;
}

export function baixarPdfAgente(d: ResultadoAgente, o: OpcoesPdfAgente) {
  const num = (d.analise.ficha?.numero_processo || 'sem-numero').replace(/[^a-zA-Z0-9_-]/g, '_');
  gerarPdfAgente(d, o).save(`Exame_admissibilidade_${num}.pdf`);
}
