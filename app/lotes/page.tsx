'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { Lote, buildMultiLink, formatDataBR, resumirLotesLidos, statusValidade } from '@/lib/lote';
import { carregarConfigNuvem, getLotesPorCodigos, obterSessaoUsuario } from '@/lib/db';
import { carregarConfig } from '@/lib/config';
import {
  baixarImagemAcumulada,
  copiarImagem,
  copiarTextoAcumulado,
  gerarImagem,
} from '@/lib/exportar';
import { CartaoLotesAcumuladosPreview } from '@/components/CartaoLotesAcumulados';
import { useToast } from '@/components/ToastProvider';
import {
  AlertCircle,
  ArrowLeft,
  Copy,
  Download,
  ExternalLink,
  Link as LinkIcon,
  RefreshCw,
} from 'lucide-react';

const EXPORT_ID = 'cartao-lotes-acumulados-publico';

function ConteudoLotesAcumulados() {
  const searchParams = useSearchParams();
  const codigosRaw = searchParams.get('codigos') || '';
  const codigosOrdenados = codigosRaw
    .split(',')
    .map((c) => c.replace(/\D/g, ''))
    .filter((c) => /^\d{10}$/.test(c));

  const assinaturaCodigos = codigosOrdenados.join(',');

  const [leituras, setLeituras] = useState<Lote[]>([]);
  const [codigosNaoEncontrados, setCodigosNaoEncontrados] = useState<string[]>([]);
  const [nomeConsultorio, setNomeConsultorio] = useState<string>(
    () => carregarConfig().nomeConsultorio
  );
  const [carregando, setCarregando] = useState<boolean>(true);
  const [erro, setErro] = useState<string | null>(null);
  const [processando, setProcessando] = useState<boolean>(false);
  const [sessaoAtiva, setSessaoAtiva] = useState<boolean>(false);
  const { mostrarPopup } = useToast();

  const carregarDados = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const lista = assinaturaCodigos ? assinaturaCodigos.split(',') : [];
      if (lista.length === 0) {
        setLeituras([]);
        setCodigosNaoEncontrados([]);
        setCarregando(false);
        return;
      }

      const [mapaLotes, configRes, sessao] = await Promise.all([
        getLotesPorCodigos(lista),
        carregarConfigNuvem(),
        obterSessaoUsuario(),
      ]);

      const encontrados: Lote[] = [];
      const faltantes: string[] = [];

      for (const codigo of lista) {
        const lote = mapaLotes[codigo];
        if (lote) {
          encontrados.push(lote);
        } else if (!faltantes.includes(codigo)) {
          faltantes.push(codigo);
        }
      }

      setLeituras(encontrados);
      setCodigosNaoEncontrados(faltantes);
      setNomeConsultorio(configRes.config.nomeConsultorio);
      setSessaoAtiva(sessao.autenticado);
    } catch (err) {
      console.error(err);
      setErro('Erro de conexão ao carregar os lotes.');
    } finally {
      setCarregando(false);
    }
  }, [assinaturaCodigos]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void carregarDados();
  }, [carregarDados]);

  const resumoPorLote = resumirLotesLidos(leituras);
  const linkEspecifico = buildMultiLink(leituras.map((l) => l.codigo));

  const handleCopiarLink = async () => {
    try {
      await navigator.clipboard.writeText(linkEspecifico);
      mostrarPopup({ tipo: 'sucesso', mensagem: 'Link específico copiado!' });
    } catch {
      mostrarPopup({ tipo: 'erro', mensagem: 'Erro ao copiar link.' });
    }
  };

  const handleCopiarTexto = async () => {
    try {
      await copiarTextoAcumulado(leituras);
      mostrarPopup({ tipo: 'sucesso', mensagem: 'Resumo e ordem copiados!' });
    } catch {
      mostrarPopup({ tipo: 'erro', mensagem: 'Erro ao copiar texto.' });
    }
  };

  const handleCopiarImg = async () => {
    setProcessando(true);
    try {
      const el = document.getElementById(EXPORT_ID);
      if (!el) throw new Error('Cartão não encontrado');
      const blob = await gerarImagem(el);
      await copiarImagem(blob);
      mostrarPopup({ tipo: 'sucesso', mensagem: 'Imagem copiada com sucesso!' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao copiar imagem.';
      mostrarPopup({ tipo: 'erro', mensagem: msg });
    } finally {
      setProcessando(false);
    }
  };

  const handleBaixarImg = async () => {
    setProcessando(true);
    try {
      const el = document.getElementById(EXPORT_ID);
      if (!el) throw new Error('Cartão não encontrado');
      const blob = await gerarImagem(el);
      baixarImagemAcumulada(leituras.length, blob);
      mostrarPopup({ tipo: 'sucesso', mensagem: 'Imagem baixada com sucesso!' });
    } catch {
      mostrarPopup({ tipo: 'erro', mensagem: 'Erro ao gerar imagem para download.' });
    } finally {
      setProcessando(false);
    }
  };

  const contagemPorCodigo = new Map<string, number>();

  return (
    <div className="min-h-[100dvh] bg-[#F6F4F3] text-[#505859] flex flex-col items-center justify-center p-3 sm:p-6">
      {carregando ? (
        <div className="bg-[#FCFBFB] rounded-2xl p-6 border border-[#E5DFDE] text-center max-w-sm w-full">
          <div className="animate-spin rounded-full h-8 w-8 border-2 border-[#CDA9A8] border-t-[#505859] mx-auto mb-3" />
          <p className="text-xs text-[#6E7677]">Carregando lotes acumulados...</p>
        </div>
      ) : erro ? (
        <div className="bg-[#FCFBFB] rounded-2xl p-6 border border-[#E5DFDE] text-center max-w-md w-full space-y-3">
          <AlertCircle className="w-10 h-10 text-[#9E7372] mx-auto" />
          <h2 className="text-base font-bold text-[#3E4546]">Erro de Conexão</h2>
          <p className="text-xs text-[#6E7677]">{erro}</p>
          <button
            type="button"
            onClick={() => void carregarDados()}
            className="px-4 py-2 bg-[#505859] hover:bg-[#3E4546] text-white font-semibold rounded-lg text-xs inline-flex items-center space-x-2 transition cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Tentar de novo</span>
          </button>
        </div>
      ) : leituras.length === 0 ? (
        <div className="bg-[#FCFBFB] rounded-2xl p-6 border border-[#E5DFDE] text-center max-w-md w-full space-y-3">
          <AlertCircle className="w-10 h-10 text-[#9E7372] mx-auto" />
          <h2 className="text-lg font-bold text-[#3E4546]">Nenhum lote encontrado</h2>
          <p className="text-xs text-[#6E7677]">
            Não foi possível localizar os lotes informados neste link.
          </p>
          <Link
            href="/"
            className="inline-block px-4 py-2 bg-[#505859] hover:bg-[#3E4546] text-white font-semibold rounded-lg text-xs transition"
          >
            Voltar ao Início
          </Link>
        </div>
      ) : (
        <div className="bg-[#FCFBFB] rounded-2xl border border-[#E5DFDE] shadow-sm max-w-2xl w-full p-4 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#EDE7E6]">
            <div className="flex items-center gap-3 min-w-0">
              <Image
                src="/logo.png"
                alt={`Logo ${nomeConsultorio}`}
                width={44}
                height={44}
                referrerPolicy="no-referrer"
                className="w-11 h-11 object-contain shrink-0"
              />
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-[#3E4546] truncate">
                  Lotes Lidos ({leituras.length})
                </h1>
                <p className="text-xs text-[#7A8283] truncate">
                  {nomeConsultorio} · {resumoPorLote.length}{' '}
                  {resumoPorLote.length === 1 ? 'lote distinto' : 'lotes distintos'}
                </p>
              </div>
            </div>

            {sessaoAtiva && (
              <Link
                href="/"
                className="shrink-0 px-3 py-1.5 bg-[#F4EFEF] hover:bg-[#EAE1E0] text-[#505859] border border-[#E5DFDE] text-xs font-semibold rounded-lg transition inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#9E7372]" />
                <span>Voltar ao App</span>
              </Link>
            )}
          </div>

          {codigosNaoEncontrados.length > 0 && (
            <div className="rounded-xl border border-[#E8C8C8] bg-[#F9EDED] px-3.5 py-2.5 text-xs text-[#8C3B3B]">
              Código(s) não localizado(s): {codigosNaoEncontrados.join(', ')}
            </div>
          )}

          <div className="border border-[#E5DFDE] rounded-xl bg-[#F8F5F5] p-2.5 sm:p-4">
            <CartaoLotesAcumuladosPreview
              leituras={leituras}
              nomeConsultorio={nomeConsultorio}
              exportId={EXPORT_ID}
            />
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={handleCopiarLink}
              className="w-full py-2.5 px-4 bg-[#505859] hover:bg-[#3E4546] text-white text-xs sm:text-sm font-semibold rounded-xl transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <LinkIcon className="w-4 h-4 text-[#CDA9A8] shrink-0" />
              <span>Copiar link</span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleCopiarImg}
                disabled={processando}
                className="py-2.5 px-3 bg-[#F4EFEF] hover:bg-[#EAE1E0] disabled:opacity-50 text-[#505859] border border-[#E5DFDE] font-semibold rounded-xl text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>{processando ? 'Processando...' : 'Copiar imagem'}</span>
              </button>

              <button
                type="button"
                onClick={handleCopiarTexto}
                className="py-2.5 px-3 bg-[#F4EFEF] hover:bg-[#EAE1E0] text-[#505859] border border-[#E5DFDE] font-semibold rounded-xl text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>Copiar texto</span>
              </button>

              <button
                type="button"
                onClick={handleBaixarImg}
                disabled={processando}
                className="py-2.5 px-3 bg-[#F4EFEF] hover:bg-[#EAE1E0] disabled:opacity-50 text-[#505859] border border-[#E5DFDE] font-semibold rounded-xl text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Baixar imagem</span>
              </button>
            </div>
          </div>

          <div className="space-y-3 pt-1">
            <h2 className="text-xs uppercase tracking-wider font-bold text-[#7A8283]">
              Resumo por Lote (Contagem Separada)
            </h2>
            <div className="space-y-2">
              {resumoPorLote.map((r) => {
                const st = statusValidade(r.lote);
                return (
                  <div
                    key={r.codigo}
                    className="rounded-xl border border-[#E5DFDE] bg-white p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono tabular-nums font-bold text-sm text-[#3E4546]">
                          {r.codigo}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[#505859] text-white text-xs font-bold tabular-nums">
                          {r.quantidade}×
                        </span>
                        <span
                          className={`text-[11px] font-bold ${
                            st === 'valido' ? 'text-[#2E6045]' : 'text-[#8C3B3B]'
                          }`}
                        >
                          {st === 'valido' ? 'VÁLIDO' : 'VENCIDO'}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-[#505859] truncate mt-0.5">
                        {r.lote.item?.trim() || 'Sem descrição'}
                      </p>
                      <p className="text-[11px] text-[#7A8283] mt-0.5">
                        Est.: {formatDataBR(r.lote.esterilizacao)} · Val.:{' '}
                        {formatDataBR(r.lote.validade)} · Resp.: {r.lote.responsavel}
                      </p>
                    </div>
                    <Link
                      href={`/${r.codigo}`}
                      className="shrink-0 p-2 rounded-lg bg-[#F4EFEF] hover:bg-[#EAE1E0] text-[#505859] border border-[#E5DFDE] transition"
                      title={`Abrir lote ${r.codigo}`}
                    >
                      <ExternalLink className="w-4 h-4 text-[#9E7372]" />
                    </Link>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <h2 className="text-xs uppercase tracking-wider font-bold text-[#7A8283]">
              Ordem Exata de Leitura ({leituras.length})
            </h2>
            <div className="rounded-xl border border-[#E5DFDE] bg-white divide-y divide-[#EDE7E6]">
              {leituras.map((l, idx) => {
                const ocorrencia = (contagemPorCodigo.get(l.codigo) || 0) + 1;
                contagemPorCodigo.set(l.codigo, ocorrencia);
                return (
                  <div
                    key={`${l.codigo}-${idx}`}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono font-bold text-[#9E7372] tabular-nums shrink-0">
                        #{idx + 1}
                      </span>
                      <span className="font-mono font-bold text-[#3E4546] tabular-nums shrink-0">
                        {l.codigo}
                      </span>
                      <span className="text-[#505859] truncate">
                        {l.item?.trim() || l.responsavel}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {ocorrencia > 1 && (
                        <span className="text-[11px] font-semibold text-[#9E7372]">
                          {ocorrencia}ª leitura
                        </span>
                      )}
                      <Link
                        href={`/${l.codigo}`}
                        className="text-[11px] font-semibold text-[#505859] hover:text-[#3E4546] underline"
                      >
                        Ver
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function LotesAcumuladosPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[100dvh] bg-[#F6F4F3] flex items-center justify-center p-4">
          <div className="bg-[#FCFBFB] rounded-2xl p-6 border border-[#E5DFDE] text-center max-w-sm w-full">
            <div className="animate-spin rounded-full h-8 w-8 border-2 border-[#CDA9A8] border-t-[#505859] mx-auto mb-3" />
            <p className="text-xs text-[#6E7677]">Carregando lotes...</p>
          </div>
        </div>
      }
    >
      <ConteudoLotesAcumulados />
    </Suspense>
  );
}
