import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { downloadAdmissibilityPDF } from '../utils/pdfGenerator';
import { baixarPdfAgente } from '../utils/pdfAgente';
import { ehAgente, ehAssistente, numeroDe, type RegistroDados } from '../../shared/registro';
import { Botao, campo, Modal, Rotulo } from './ui';

interface PDFExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: RegistroDados;
  responsavel?: string;
}

export const PDFExportModal: React.FC<PDFExportModalProps> = ({ isOpen, onClose, data, responsavel }) => {
  const [includeMinuta, setIncludeMinuta] = useState(true);
  const [includeQuadro, setIncludeQuadro] = useState(true);
  const [assessorName, setAssessorName] = useState(responsavel || '');
  const [isGenerating, setIsGenerating] = useState(false);

  if (!isOpen || ehAssistente(data)) return null;

  const handleDownload = () => {
    setIsGenerating(true);
    setTimeout(() => {
      try {
        if (ehAgente(data)) baixarPdfAgente(data, { assessorName, incluirMinuta: includeMinuta, incluirFontes: includeQuadro });
        else downloadAdmissibilityPDF(data, undefined, { includeMinuta, includeQuadro, assessorName });
      } finally {
        setIsGenerating(false);
        onClose();
      }
    }, 200);
  };

  return (
    <Modal
      titulo={ehAgente(data) ? 'Exportar o exame' : 'Exportar nota técnica'}
      subtitulo={<span className="num">{numeroDe(data) || 'Processo sem número'}</span>}
      onClose={onClose}
      rodape={
        <>
          <Botao variante="discreto" onClick={onClose}>
            Cancelar
          </Botao>
          <Botao variante="primario" onClick={handleDownload} disabled={isGenerating}>
            <Download className="size-4" />
            {isGenerating ? 'Gerando…' : 'Baixar PDF'}
          </Botao>
        </>
      }
    >
      <div className="space-y-5 text-sm">
        <p className="text-tinta-2">
          {ehAgente(data)
            ? 'Providência de cada recurso com o quadro de capítulos e os destaques a conferir.'
            : 'Nota técnica com a preliminar de sobrestamento, os pressupostos, o exame de cada recurso e a proposta.'}
        </p>
        <div>
          <Rotulo htmlFor="assessor">Assina a nota</Rotulo>
          <input id="assessor" type="text" value={assessorName} onChange={(e) => setAssessorName(e.target.value)} className={campo} />
        </div>
        <div className="space-y-2.5">
          <label className="flex cursor-pointer items-center gap-2.5 text-tinta">
            <input type="checkbox" checked={includeMinuta} onChange={(e) => setIncludeMinuta(e.target.checked)} />
            Anexar a minuta da decisão
          </label>
          <label className="flex cursor-pointer items-center gap-2.5 text-tinta">
            <input type="checkbox" checked={includeQuadro} onChange={(e) => setIncludeQuadro(e.target.checked)} />
            {ehAgente(data) ? 'Anexar as fontes das afirmações' : 'Anexar o quadro de requisitos por recurso'}
          </label>
        </div>
      </div>
    </Modal>
  );
};
