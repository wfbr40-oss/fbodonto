'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Lote, buildMultiLink, formatDataBR, resumirLotesLidos, statusValidade } from '@/lib/lote';
import { getLogoEmCache, precarregarLogo } from '@/lib/logoCache';

const qrMultiCache = new Map<string, string>();

type CartaoLotesAcumuladosProps = {
  leituras: Lote[];
  logo?: string | null;
  nomeConsultorio?: string;
  exportId?: string;
};

export function CartaoLotesAcumulados({
  leituras,
  logo = '/logo.png',
  nomeConsultorio = 'FB Odonto',
  exportId = 'cartao-lotes-acumulados-exportavel',
}: CartaoLotesAcumuladosProps) {
  const codigos = leituras.map((l) => l.codigo);
  const linkMulti = buildMultiLink(codigos);
  const resumo = resumirLotesLidos(leituras);
  const logoUrlPadrao = logo || '/logo.png';

  const [qrDataUrl, setQrDataUrl] = useState<string>(() => qrMultiCache.get(linkMulti) || '');
  const [logoResolvida, setLogoResolvida] = useState<string>(
    () => getLogoEmCache(logoUrlPadrao) || logoUrlPadrao
  );
  const logoSrc = getLogoEmCache(logoUrlPadrao) || logoResolvida;

  useEffect(() => {
    let ativo = true;
    if (!getLogoEmCache(logoUrlPadrao)) {
      precarregarLogo(logoUrlPadrao)
        .then((url) => {
          if (ativo) setLogoResolvida(url);
        })
        .catch(() => undefined);
    }
    return () => {
      ativo = false;
    };
  }, [logoUrlPadrao]);

  useEffect(() => {
    let ativo = true;
    if (qrMultiCache.has(linkMulti)) {
      return;
    }

    QRCode.toDataURL(linkMulti, {
      width: 160,
      margin: 1,
      color: { dark: '#3E4546', light: '#FFFFFF' },
    })
      .then((url) => {
        qrMultiCache.set(linkMulti, url);
        if (ativo) setQrDataUrl(url);
      })
      .catch((err) => console.error('Erro ao gerar QR Code múltiplo:', err));

    return () => {
      ativo = false;
    };
  }, [linkMulti]);

  const qrSrcFinal = qrMultiCache.get(linkMulti) || qrDataUrl;
  const contagemPorCodigo = new Map<string, number>();

  return (
    <div
      id={exportId}
      className="w-[600px] bg-white text-[#505859] border border-[#E5DFDE] py-[18px] px-7 font-sans box-border"
      style={{ backgroundColor: '#ffffff' }}
    >
      <div className="flex items-center justify-between gap-4 border-b border-[#EDE7E6] pb-3 mb-3.5">
        <div className="flex items-center shrink-0">
          <img
            src={logoSrc}
            alt={`Logo ${nomeConsultorio}`}
            loading="eager"
            decoding="sync"
            className="h-[72px] max-w-[180px] object-contain"
          />
        </div>
        <div className="flex-1 min-w-0 text-center px-2">
          <div className="text-base font-bold text-[#3E4546] leading-snug break-words">
            {nomeConsultorio}
          </div>
          <div className="text-[11px] uppercase tracking-wider text-[#9E7372] font-semibold mt-0.5">
            Comprovante de Lotes Lidos
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-lg font-bold text-[#3E4546] tabular-nums">
            {leituras.length} {leituras.length === 1 ? 'item' : 'itens'}
          </div>
          <div className="text-[11px] text-[#7A8283] tabular-nums">
            {resumo.length} {resumo.length === 1 ? 'lote distinto' : 'lotes distintos'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4 mb-3">
        <div className="col-span-2 space-y-3">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#7A8283] font-bold mb-1.5">
              Resumo por Lote (Contagem)
            </div>
            <div className="space-y-1.5">
              {resumo.map((r) => {
                const status = statusValidade(r.lote);
                return (
                  <div
                    key={r.codigo}
                    className="flex items-center justify-between gap-2 bg-[#F8F5F5] border border-[#E8E1E0] rounded-lg px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums font-bold text-xs text-[#3E4546]">
                          {r.codigo}
                        </span>
                        <span
                          className={`text-[10px] font-bold ${
                            status === 'valido' ? 'text-[#2E6045]' : 'text-[#8C3B3B]'
                          }`}
                        >
                          {status === 'valido' ? 'VÁLIDO' : 'VENCIDO'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#505859] truncate">
                        {r.lote.item?.trim() || 'Sem descrição'} · Val: {formatDataBR(r.lote.validade)}
                      </div>
                    </div>
                    <span className="shrink-0 px-2 py-0.5 rounded-md bg-[#505859] text-white text-xs font-bold tabular-nums">
                      {r.quantidade}×
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#7A8283] font-bold mb-1.5">
              Ordem Exata de Leitura
            </div>
            <div className="space-y-1">
              {leituras.map((l, idx) => {
                const ocorrencia = (contagemPorCodigo.get(l.codigo) || 0) + 1;
                contagemPorCodigo.set(l.codigo, ocorrencia);
                return (
                  <div
                    key={`${l.codigo}-${idx}`}
                    className="flex items-center justify-between gap-2 text-[11px] border-b border-[#F1ECEB] pb-1 last:border-b-0"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono font-bold text-[#9E7372] tabular-nums shrink-0">
                        #{idx + 1}
                      </span>
                      <span className="font-mono font-semibold text-[#3E4546] tabular-nums shrink-0">
                        {l.codigo}
                      </span>
                      <span className="text-[#505859] truncate">
                        {l.item?.trim() || l.responsavel}
                      </span>
                    </div>
                    {ocorrencia > 1 && (
                      <span className="text-[10px] font-semibold text-[#9E7372] shrink-0">
                        {ocorrencia}ª leitura
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-center justify-center bg-[#F8F5F5] p-3.5 rounded-lg border border-[#E8E1E0] text-center self-start">
          {qrSrcFinal ? (
            <img src={qrSrcFinal} alt="QR Code dos lotes" decoding="sync" className="w-24 h-24 object-contain mb-2" />
          ) : (
            <div className="w-24 h-24 bg-[#EDE7E6] animate-pulse mb-2" />
          )}
          <span className="text-[10px] font-mono text-[#505859] break-all leading-tight">
            {linkMulti}
          </span>
        </div>
      </div>

      <div className="border-t border-[#EDE7E6] pt-2 text-center text-[11px] text-[#7A8283]">
        Gerado pelo sistema de esterilização · Leitura acumulada
      </div>
    </div>
  );
}

export function CartaoLotesAcumuladosPreview({
  leituras,
  nomeConsultorio,
  exportId,
}: CartaoLotesAcumuladosProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const assinatura = leituras.map((l) => l.codigo).join(',');

  useLayoutEffect(() => {
    const atualizar = () => {
      const container = containerRef.current;
      const frame = frameRef.current;
      const card = cardRef.current;
      if (!container || !frame || !card) return;

      const larguraDisponivel = container.clientWidth;
      const escala = larguraDisponivel > 0 ? Math.min(1, larguraDisponivel / 600) : 1;
      const alturaCard = card.offsetHeight;

      frame.style.width = `${Math.round(600 * escala)}px`;
      frame.style.height = `${Math.round(alturaCard * escala)}px`;
      card.style.transform = `scale(${escala})`;
      container.style.opacity = '1';
    };

    atualizar();
    const ro = new ResizeObserver(atualizar);
    if (containerRef.current) ro.observe(containerRef.current);
    if (cardRef.current) ro.observe(cardRef.current);

    return () => {
      ro.disconnect();
    };
  }, [assinatura]);

  return (
    <div
      ref={containerRef}
      style={{ opacity: 0 }}
      className="w-full flex justify-center overflow-hidden"
    >
      <div
        ref={frameRef}
        style={{
          width: '600px',
          height: '320px',
        }}
        className="relative shrink-0"
      >
        <div
          ref={cardRef}
          style={{
            transform: 'scale(1)',
            transformOrigin: 'top left',
          }}
          className="w-[600px]"
        >
          <CartaoLotesAcumulados
            leituras={leituras}
            logo="/logo.png"
            nomeConsultorio={nomeConsultorio}
            exportId={exportId}
          />
        </div>
      </div>
    </div>
  );
}
