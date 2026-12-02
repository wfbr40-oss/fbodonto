'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import jsQR from 'jsqr';
import {
  Lote,
  buildLink,
  buildMultiLink,
  formatDataBR,
  resumirLotesLidos,
  statusValidade,
} from '@/lib/lote';
import { getLote, getLotesPorCodigos } from '@/lib/db';
import {
  gerarImagem,
  copiarImagem,
  copiarTexto,
  baixarImagem,
  copiarTextoAcumulado,
  baixarImagemAcumulada,
} from '@/lib/exportar';
import CartaoPreviewResponsivo from '@/components/CartaoPreviewResponsivo';
import { CartaoLotesAcumuladosPreview } from '@/components/CartaoLotesAcumulados';
import ModalCartaoLote from '@/components/ModalCartaoLote';
import { useToast } from '@/components/ToastProvider';
import {
  Camera,
  CameraOff,
  Search,
  Upload,
  Copy,
  Download,
  Printer,
  RotateCcw,
  Eye,
  Link as LinkIcon,
  Layers,
  Plus,
  Trash2,
  X,
  ExternalLink,
  CheckSquare,
} from 'lucide-react';

type LeitorQrCodeProps = {
  nomeConsultorio: string;
  onReimprimir?: (lote: Lote) => void;
  permitirReimpressao?: boolean;
};

type ItemAcumulado = {
  uid: string;
  lote: Lote;
};

type OrigemLeitura = 'camera' | 'manual' | 'imagem';

const EXPORT_ACUMULADO_ID = 'cartao-lotes-acumulados-leitor';

function extrairCodigosLote(texto: string): string[] {
  const matches = texto.match(/\d{10}/g);
  if (matches && matches.length > 0) {
    return matches;
  }
  const apenasDigitos = texto.replace(/\D/g, '');
  return apenasDigitos.length === 10 ? [apenasDigitos] : [];
}

function gerarUidItem(codigo: string): string {
  return `${codigo}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function LeitorQrCode({
  nomeConsultorio,
  onReimprimir,
  permitirReimpressao = true,
}: LeitorQrCodeProps) {
  const podeReimprimir = Boolean(permitirReimpressao && onReimprimir);
  const [cameraAtiva, setCameraAtiva] = useState(false);
  const [modoAcumular, setModoAcumular] = useState(true);
  const [itensAcumulados, setItensAcumulados] = useState<ItemAcumulado[]>([]);
  const [ultimoAdicionado, setUltimoAdicionado] = useState<{
    codigo: string;
    item: string;
    ordem: number;
  } | null>(null);
  const [codigoManual, setCodigoManual] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [loteEncontrado, setLoteEncontrado] = useState<Lote | null>(null);
  const [loteModal, setLoteModal] = useState<Lote | null>(null);
  const [processandoExport, setProcessandoExport] = useState(false);
  const [processandoExportAcumulado, setProcessandoExportAcumulado] = useState(false);
  const [modalCartaoAberto, setModalCartaoAberto] = useState(false);
  const { mostrarPopup } = useToast();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const modoAcumularRef = useRef<boolean>(modoAcumular);
  const itensAcumuladosRef = useRef<ItemAcumulado[]>(itensAcumulados);
  const lotesCacheRef = useRef<Map<string, Lote>>(new Map());
  const buscandoFrameRef = useRef<boolean>(false);
  const ultimoScanRef = useRef<{
    assinatura: string;
    timestamp: number;
    framesSemQr: number;
  }>({
    assinatura: '',
    timestamp: 0,
    framesSemQr: 0,
  });

  useEffect(() => {
    modoAcumularRef.current = modoAcumular;
  }, [modoAcumular]);

  useEffect(() => {
    itensAcumuladosRef.current = itensAcumulados;
  }, [itensAcumulados]);

  const pararCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    buscandoFrameRef.current = false;
    setCameraAtiva(false);
  }, []);

  useEffect(() => {
    return () => {
      pararCamera();
    };
  }, [pararCamera]);

  const adicionarLotesAcumulados = useCallback(
    (lotesParaAdicionar: Lote[]) => {
      if (lotesParaAdicionar.length === 0) return;

      const novosItens: ItemAcumulado[] = lotesParaAdicionar.map((lote) => ({
        uid: gerarUidItem(lote.codigo),
        lote,
      }));

      const listaAtualizada = [...itensAcumuladosRef.current, ...novosItens];
      itensAcumuladosRef.current = listaAtualizada;
      setItensAcumulados(listaAtualizada);

      const ultimo = lotesParaAdicionar[lotesParaAdicionar.length - 1];
      const totalAtual = listaAtualizada.length;
      setUltimoAdicionado({
        codigo: ultimo.codigo,
        item: ultimo.item,
        ordem: totalAtual,
      });

      if (lotesParaAdicionar.length === 1) {
        mostrarPopup({
          tipo: 'sucesso',
          mensagem: `#${totalAtual} · Lote ${ultimo.codigo} adicionado`,
        });
      } else {
        mostrarPopup({
          tipo: 'sucesso',
          mensagem: `${lotesParaAdicionar.length} itens adicionados (total: ${totalAtual})`,
        });
      }
    },
    [mostrarPopup]
  );

  const buscarLotePorTexto = useCallback(
    async (texto: string, origem: OrigemLeitura = 'manual') => {
      const codigos = extrairCodigosLote(texto);
      if (codigos.length === 0) {
        if (origem !== 'camera' || !modoAcumularRef.current) {
          mostrarPopup({
            tipo: 'erro',
            mensagem: 'QR Code ou código inválido. Informe um código de lote com 10 dígitos.',
          });
        } else {
          mostrarPopup({
            tipo: 'erro',
            mensagem: 'QR Code inválido para lote de esterilização.',
          });
        }
        return;
      }

      const emModoAcumular = modoAcumularRef.current;

      if (!emModoAcumular && origem === 'camera') {
        pararCamera();
      }

      buscandoFrameRef.current = true;
      setCarregando(true);

      try {
        if (emModoAcumular) {
          const faltantesParaBuscar = Array.from(
            new Set(codigos.filter((c) => !lotesCacheRef.current.has(c)))
          );

          if (faltantesParaBuscar.length === 1) {
            const loteUnico = await getLote(faltantesParaBuscar[0]);
            if (loteUnico) {
              lotesCacheRef.current.set(loteUnico.codigo, loteUnico);
            }
          } else if (faltantesParaBuscar.length > 1) {
            const mapa = await getLotesPorCodigos(faltantesParaBuscar);
            Object.values(mapa).forEach((lote) => {
              lotesCacheRef.current.set(lote.codigo, lote);
            });
          }

          const lotesResolvidos: Lote[] = [];
          const naoEncontrados: string[] = [];

          for (const codigo of codigos) {
            const lote = lotesCacheRef.current.get(codigo);
            if (lote) {
              lotesResolvidos.push(lote);
            } else if (!naoEncontrados.includes(codigo)) {
              naoEncontrados.push(codigo);
            }
          }

          if (lotesResolvidos.length > 0) {
            adicionarLotesAcumulados(lotesResolvidos);
            if (origem === 'manual') {
              setCodigoManual('');
            }
          }

          if (naoEncontrados.length > 0) {
            mostrarPopup({
              tipo: 'erro',
              mensagem: `Lote(s) não encontrado(s): ${naoEncontrados.join(', ')}`,
            });
          }
          return;
        }

        const codigoPrincipal = codigos[0];
        const lote =
          lotesCacheRef.current.get(codigoPrincipal) || (await getLote(codigoPrincipal));

        if (!lote) {
          setLoteEncontrado(null);
          setLoteModal(null);
          setModalCartaoAberto(false);
          mostrarPopup({
            tipo: 'erro',
            mensagem: `Lote ${codigoPrincipal} não encontrado no sistema.`,
          });
        } else {
          lotesCacheRef.current.set(lote.codigo, lote);
          setLoteEncontrado(lote);
          setLoteModal(lote);
          setModalCartaoAberto(true);
        }
      } catch {
        mostrarPopup({
          tipo: 'erro',
          mensagem: 'Erro de conexão ao consultar o lote.',
        });
      } finally {
        buscandoFrameRef.current = false;
        setCarregando(false);
      }
    },
    [pararCamera, mostrarPopup, adicionarLotesAcumulados]
  );

  const iniciarCamera = useCallback(async () => {
    if (!modoAcumularRef.current) {
      setLoteEncontrado(null);
      setLoteModal(null);
      setModalCartaoAberto(false);
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      mostrarPopup({
        tipo: 'erro',
        mensagem:
          'Câmera não disponível neste navegador. Use a leitura por imagem ou digite o código do lote.',
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      buscandoFrameRef.current = false;
      ultimoScanRef.current = { assinatura: '', timestamp: 0, framesSemQr: 0 };
      setCameraAtiva(true);

      const video = videoRef.current;
      if (!video) return;

      video.srcObject = stream;
      video.setAttribute('playsinline', 'true');
      await video.play();

      const escanearFrame = () => {
        const vid = videoRef.current;
        const canvas = canvasRef.current;
        if (!vid || !canvas || !streamRef.current) return;

        if (
          !buscandoFrameRef.current &&
          vid.readyState === vid.HAVE_ENOUGH_DATA &&
          vid.videoWidth > 0 &&
          vid.videoHeight > 0
        ) {
          canvas.width = vid.videoWidth;
          canvas.height = vid.videoHeight;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(imageData.data, imageData.width, imageData.height, {
              inversionAttempts: 'dontInvert',
            });

            if (code && code.data) {
              ultimoScanRef.current.framesSemQr = 0;

              if (!modoAcumularRef.current) {
                void buscarLotePorTexto(code.data, 'camera');
                return;
              }

              const assinatura = extrairCodigosLote(code.data).join(',') || code.data.trim();
              const agora = Date.now();
              const mesmoQrRecente =
                assinatura === ultimoScanRef.current.assinatura &&
                agora - ultimoScanRef.current.timestamp < 2200;

              if (!mesmoQrRecente) {
                ultimoScanRef.current = {
                  assinatura,
                  timestamp: agora,
                  framesSemQr: 0,
                };
                void buscarLotePorTexto(code.data, 'camera');
              }
            } else {
              ultimoScanRef.current.framesSemQr += 1;
              if (ultimoScanRef.current.framesSemQr >= 8) {
                ultimoScanRef.current.assinatura = '';
              }
            }
          }
        }

        if (streamRef.current) {
          rafRef.current = requestAnimationFrame(escanearFrame);
        }
      };

      rafRef.current = requestAnimationFrame(escanearFrame);
    } catch {
      pararCamera();
      mostrarPopup({
        tipo: 'erro',
        mensagem:
          'Não foi possível acessar a câmera. Verifique as permissões do navegador ou envie uma foto do QR Code.',
      });
    }
  }, [buscarLotePorTexto, mostrarPopup, pararCamera]);

  const handleToggleModoAcumular = () => {
    const proximoModo = !modoAcumular;
    modoAcumularRef.current = proximoModo;
    setModoAcumular(proximoModo);
    ultimoScanRef.current = { assinatura: '', timestamp: 0, framesSemQr: 0 };

    if (proximoModo && loteEncontrado) {
      if (itensAcumuladosRef.current.length === 0) {
        adicionarLotesAcumulados([loteEncontrado]);
      }
      setLoteEncontrado(null);
      setModalCartaoAberto(false);
    } else if (!proximoModo && itensAcumuladosRef.current.length === 1) {
      setLoteEncontrado(itensAcumuladosRef.current[0].lote);
      itensAcumuladosRef.current = [];
      setItensAcumulados([]);
      setUltimoAdicionado(null);
    }
  };

  const handleContinuarLendoEAcumular = () => {
    const baseLote = loteEncontrado;
    if (!baseLote) return;
    modoAcumularRef.current = true;
    setModoAcumular(true);
    if (itensAcumuladosRef.current.length === 0) {
      adicionarLotesAcumulados([baseLote]);
    }
    setLoteEncontrado(null);
    setModalCartaoAberto(false);
    void iniciarCamera();
  };

  const handleLerImagem = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const img = new window.Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          mostrarPopup({ tipo: 'erro', mensagem: 'Não foi possível processar a imagem.' });
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (code && code.data) {
          void buscarLotePorTexto(code.data, 'imagem');
        } else {
          mostrarPopup({
            tipo: 'erro',
            mensagem:
              'Nenhum QR Code identificado nesta imagem. Tente aproximar e enquadrar melhor.',
          });
        }
      };
      img.onerror = () => mostrarPopup({ tipo: 'erro', mensagem: 'Arquivo de imagem inválido.' });
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleBuscaManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!codigoManual.trim()) return;
    void buscarLotePorTexto(codigoManual.trim(), 'manual');
  };

  const handleRemoverItemAcumulado = (uid: string) => {
    const filtrados = itensAcumuladosRef.current.filter((item) => item.uid !== uid);
    itensAcumuladosRef.current = filtrados;
    setItensAcumulados(filtrados);
    if (filtrados.length === 0) {
      setUltimoAdicionado(null);
    }
  };

  const handleLimparAcumulados = () => {
    itensAcumuladosRef.current = [];
    setItensAcumulados([]);
    setUltimoAdicionado(null);
    lotesCacheRef.current.clear();
  };

  const loteUnico = modoAcumular
    ? itensAcumulados.length === 1
      ? itensAcumulados[0].lote
      : null
    : loteEncontrado;

  const handleCopiarLink = async () => {
    if (!loteUnico) return;
    try {
      await navigator.clipboard.writeText(buildLink(loteUnico.codigo));
      mostrarPopup({ tipo: 'sucesso', mensagem: 'Link público copiado!' });
    } catch {
      mostrarPopup({ tipo: 'erro', mensagem: 'Erro ao copiar link.' });
    }
  };

  const handleCopiarImg = async () => {
    if (!loteUnico) return;
    setProcessandoExport(true);
    try {
      const el = document.getElementById('cartao-lote-exportavel');
      if (!el) throw new Error('Cartão não encontrado');
      const blob = await gerarImagem(el);
      await copiarImagem(blob);
      mostrarPopup({ tipo: 'sucesso', mensagem: 'Imagem copiada com sucesso!' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao copiar imagem.';
      mostrarPopup({ tipo: 'erro', mensagem: msg });
    } finally {
      setProcessandoExport(false);
    }
  };

  const handleCopiarTexto = async () => {
    if (!loteUnico) return;
    try {
      await copiarTexto(loteUnico);
      mostrarPopup({ tipo: 'sucesso', mensagem: 'Texto e link copiados!' });
    } catch {
      mostrarPopup({ tipo: 'erro', mensagem: 'Erro ao copiar texto.' });
    }
  };

  const handleBaixarImg = async () => {
    if (!loteUnico) return;
    setProcessandoExport(true);
    try {
      const el = document.getElementById('cartao-lote-exportavel');
      if (!el) throw new Error('Cartão não encontrado');
      const blob = await gerarImagem(el);
      baixarImagem(loteUnico, blob);
      mostrarPopup({ tipo: 'sucesso', mensagem: 'Imagem baixada com sucesso!' });
    } catch {
      mostrarPopup({ tipo: 'erro', mensagem: 'Erro ao gerar imagem para download.' });
    } finally {
      setProcessandoExport(false);
    }
  };

  const leiturasAcumuladas = itensAcumulados.map((item) => item.lote);
  const codigosAcumulados = leiturasAcumuladas.map((l) => l.codigo);
  const resumoAcumulado = resumirLotesLidos(leiturasAcumuladas);
  const linkAcumulado = buildMultiLink(codigosAcumulados);
  const possuiMultiplosLotes = itensAcumulados.length >= 2;

  const handleCopiarLinkAcumulado = async () => {
    if (!possuiMultiplosLotes) return;
    try {
      await navigator.clipboard.writeText(linkAcumulado);
      mostrarPopup({ tipo: 'sucesso', mensagem: 'Link específico dos lotes copiado!' });
    } catch {
      mostrarPopup({ tipo: 'erro', mensagem: 'Erro ao copiar link.' });
    }
  };

  const handleCopiarImgAcumulado = async () => {
    if (!possuiMultiplosLotes) return;
    setProcessandoExportAcumulado(true);
    try {
      const el = document.getElementById(EXPORT_ACUMULADO_ID);
      if (!el) throw new Error('Cartão não encontrado');
      const blob = await gerarImagem(el);
      await copiarImagem(blob);
      mostrarPopup({ tipo: 'sucesso', mensagem: 'Imagem copiada com sucesso!' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao copiar imagem.';
      mostrarPopup({ tipo: 'erro', mensagem: msg });
    } finally {
      setProcessandoExportAcumulado(false);
    }
  };

  const handleCopiarTextoAcumulado = async () => {
    if (!possuiMultiplosLotes) return;
    try {
      await copiarTextoAcumulado(leiturasAcumuladas);
      mostrarPopup({ tipo: 'sucesso', mensagem: 'Resumo e ordem copiados!' });
    } catch {
      mostrarPopup({ tipo: 'erro', mensagem: 'Erro ao copiar texto.' });
    }
  };

  const handleBaixarImgAcumulado = async () => {
    if (!possuiMultiplosLotes) return;
    setProcessandoExportAcumulado(true);
    try {
      const el = document.getElementById(EXPORT_ACUMULADO_ID);
      if (!el) throw new Error('Cartão não encontrado');
      const blob = await gerarImagem(el);
      baixarImagemAcumulada(leiturasAcumuladas.length, blob);
      mostrarPopup({ tipo: 'sucesso', mensagem: 'Imagem baixada com sucesso!' });
    } catch {
      mostrarPopup({ tipo: 'erro', mensagem: 'Erro ao gerar imagem para download.' });
    } finally {
      setProcessandoExportAcumulado(false);
    }
  };

  const contagemPorCodigo = new Map<string, number>();

  return (
    <div className="space-y-6">
      <div className="bg-[#FCFBFB] rounded-xl border border-[#E5DFDE] p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#3E4546]">Leitor de QR Code</h2>
            <p className="text-xs text-[#7A8283] mt-0.5">
              {modoAcumular
                ? 'Modo contínuo ativo: leia 1 lote normalmente ou leia 2 ou mais QR Codes para acumular e gerar um link específico.'
                : 'Aponte a câmera para a etiqueta ou envie uma imagem para consultar o lote.'}
            </p>
          </div>

          <button
            type="button"
            onClick={handleToggleModoAcumular}
            aria-pressed={modoAcumular}
            className={`px-3.5 py-2 rounded-lg border text-xs font-semibold transition inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 ${
              modoAcumular
                ? 'bg-[#505859] text-white border-[#505859]'
                : 'bg-[#F4EFEF] hover:bg-[#EAE1E0] text-[#505859] border-[#E5DFDE]'
            }`}
          >
            {modoAcumular ? (
              <CheckSquare className="w-4 h-4 text-[#CDA9A8]" />
            ) : (
              <Layers className="w-4 h-4 text-[#9E7372]" />
            )}
            <span>Acumular vários QR Codes</span>
          </button>
        </div>

        <div className="relative bg-[#3E4546] rounded-xl overflow-hidden aspect-video flex items-center justify-center border border-[#E5DFDE]">
          <video
            ref={videoRef}
            muted
            playsInline
            className={`w-full h-full object-cover ${cameraAtiva ? 'block' : 'hidden'}`}
          />
          <canvas ref={canvasRef} className="hidden" />

          {cameraAtiva ? (
            <>
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-40 h-40 sm:w-44 sm:h-44 border-2 border-[#CDA9A8] rounded-xl shadow-[0_0_0_9999px_rgba(62,69,70,0.45)]" />
              </div>

              {modoAcumular && (
                <>
                  <div className="pointer-events-none absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                    <span className="px-2.5 py-1 rounded-md bg-[#3E4546]/85 text-white text-[11px] font-semibold border border-[#CDA9A8]/50">
                      Leitura contínua ativa
                    </span>
                    <span className="px-2.5 py-1 rounded-md bg-[#505859]/90 text-white text-[11px] font-bold tabular-nums border border-[#CDA9A8]/50">
                      {itensAcumulados.length}{' '}
                      {itensAcumulados.length === 1 ? 'lido' : 'lidos'}
                    </span>
                  </div>

                  {ultimoAdicionado && (
                    <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex justify-center">
                      <div className="px-3 py-1.5 rounded-lg bg-[#2E6045]/95 text-white text-xs font-semibold truncate max-w-full shadow">
                        #{ultimoAdicionado.ordem} · {ultimoAdicionado.codigo}
                        {ultimoAdicionado.item?.trim()
                          ? ` — ${ultimoAdicionado.item.trim()}`
                          : ''}
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          ) : (
            <div className="text-center px-4 py-6 text-[#D8D1D0] space-y-2">
              <Camera className="w-10 h-10 mx-auto text-[#CDA9A8]" />
              <p className="text-sm font-medium text-white">Câmera desativada</p>
              <p className="text-xs text-[#D8D1D0]">
                {modoAcumular
                  ? 'Clique em "Ativar Câmera Contínua" para ler um ou vários QR Codes em sequência.'
                  : 'Clique em "Ativar Câmera" para escanear uma etiqueta de esterilização.'}
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          {!cameraAtiva ? (
            <button
              type="button"
              onClick={iniciarCamera}
              className="flex-1 py-2.5 px-4 bg-[#505859] hover:bg-[#3E4546] text-white text-sm font-semibold rounded-lg transition inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Camera className="w-4 h-4 text-[#CDA9A8]" />
              <span>{modoAcumular ? 'Ativar Câmera Contínua' : 'Ativar Câmera'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={pararCamera}
              className="flex-1 py-2.5 px-4 bg-[#8C4A49] hover:bg-[#733B3A] text-white text-sm font-semibold rounded-lg transition inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <CameraOff className="w-4 h-4" />
              <span>Parar Câmera</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="py-2.5 px-4 bg-[#F4EFEF] hover:bg-[#EAE1E0] text-[#505859] border border-[#E5DFDE] text-sm font-semibold rounded-lg transition inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-4 h-4 text-[#9E7372]" />
            <span>Enviar Imagem</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleLerImagem}
            className="hidden"
          />
        </div>

        <div className="pt-4 border-t border-[#EDE7E6]">
          <form onSubmit={handleBuscaManual} className="space-y-2">
            <label className="block text-xs font-semibold text-[#6E7677]">
              {modoAcumular
                ? 'Ou digite/cole um ou mais códigos para adicionar à leitura'
                : 'Ou digite o código do lote / cole o link da etiqueta'}
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={codigoManual}
                onChange={(e) => setCodigoManual(e.target.value)}
                placeholder={
                  modoAcumular
                    ? 'Ex: 2026112501 ou 2026112501, 2026112502'
                    : 'Ex: 2026112501'
                }
                className="flex-1 px-3.5 py-2.5 bg-white border border-[#DCD4D3] rounded-lg text-sm font-mono text-[#3E4546] focus:outline-none focus:ring-2 focus:ring-[#CDA9A8]/55 focus:border-[#B58988]"
              />
              <button
                type="submit"
                disabled={carregando}
                className="w-full sm:w-auto px-4 py-2.5 bg-[#505859] hover:bg-[#3E4546] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                {modoAcumular ? (
                  <Plus className="w-4 h-4 text-[#CDA9A8]" />
                ) : (
                  <Search className="w-4 h-4 text-[#CDA9A8]" />
                )}
                <span>
                  {carregando ? 'Buscando...' : modoAcumular ? 'Adicionar' : 'Buscar'}
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {possuiMultiplosLotes && (
        <div className="bg-[#FCFBFB] rounded-xl border border-[#E5DFDE] p-4 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EDE7E6]">
            <div>
              <h3 className="text-base font-bold text-[#3E4546] flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#9E7372]" />
                <span>Itens Acumulados ({leiturasAcumuladas.length})</span>
              </h3>
              <p className="text-xs text-[#7A8283] mt-0.5 tabular-nums">
                {leiturasAcumuladas.length} itens lidos · {resumoAcumulado.length}{' '}
                {resumoAcumulado.length === 1 ? 'lote distinto' : 'lotes distintos'}
              </p>
            </div>

            <button
              type="button"
              onClick={handleLimparAcumulados}
              className="px-3 py-1.5 text-xs font-semibold text-[#8C3B3B] hover:bg-[#F9EDED] border border-[#E8C8C8] rounded-lg transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpar lista</span>
            </button>
          </div>

          <div className="rounded-xl border border-[#E5DFDE] bg-[#F8F5F5] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#7A8283]">
                Link específico desta leitura
              </span>
              <Link
                href={`/lotes?codigos=${codigosAcumulados.join(',')}`}
                className="text-xs font-semibold text-[#9E7372] hover:text-[#7F5857] inline-flex items-center gap-1"
              >
                <span>Abrir página</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
            <p className="text-xs font-mono text-[#3E4546] break-all bg-white border border-[#E5DFDE] rounded-lg px-2.5 py-2 select-all">
              {linkAcumulado}
            </p>
          </div>

          <div className="border border-[#E5DFDE] rounded-xl bg-[#F8F5F5] p-2.5 sm:p-4">
            <CartaoLotesAcumuladosPreview
              leituras={leiturasAcumuladas}
              nomeConsultorio={nomeConsultorio}
              exportId={EXPORT_ACUMULADO_ID}
            />
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={handleCopiarLinkAcumulado}
              className="w-full py-2.5 px-4 bg-[#505859] hover:bg-[#3E4546] text-white text-sm font-semibold rounded-lg transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <LinkIcon className="w-4 h-4 text-[#CDA9A8]" />
              <span>Copiar link</span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleCopiarImgAcumulado}
                disabled={processandoExportAcumulado}
                className="py-2.5 px-3 bg-[#F4EFEF] hover:bg-[#EAE1E0] disabled:opacity-50 text-[#505859] border border-[#E5DFDE] text-xs font-semibold rounded-lg transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{processandoExportAcumulado ? 'Processando...' : 'Copiar imagem'}</span>
              </button>

              <button
                type="button"
                onClick={handleCopiarTextoAcumulado}
                className="py-2.5 px-3 bg-[#F4EFEF] hover:bg-[#EAE1E0] text-[#505859] border border-[#E5DFDE] text-xs font-semibold rounded-lg transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copiar texto</span>
              </button>

              <button
                type="button"
                onClick={handleBaixarImgAcumulado}
                disabled={processandoExportAcumulado}
                className="py-2.5 px-3 bg-[#F4EFEF] hover:bg-[#EAE1E0] disabled:opacity-50 text-[#505859] border border-[#E5DFDE] text-xs font-semibold rounded-lg transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Baixar imagem</span>
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <h4 className="text-xs uppercase tracking-wider font-bold text-[#7A8283]">
              Resumo por Lote (Contagem Separada)
            </h4>
            <div className="space-y-2">
              {resumoAcumulado.map((r) => {
                const st = statusValidade(r.lote);
                return (
                  <div
                    key={r.codigo}
                    className="rounded-xl border border-[#E5DFDE] bg-white p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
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
                      <p className="text-xs text-[#505859] truncate mt-0.5">
                        {r.lote.item?.trim() || 'Sem descrição'} · Val:{' '}
                        {formatDataBR(r.lote.validade)} · Resp: {r.lote.responsavel}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => adicionarLotesAcumulados([r.lote])}
                        className="px-2.5 py-1.5 bg-[#F4EFEF] hover:bg-[#EAE1E0] text-[#505859] border border-[#E5DFDE] rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer"
                        title={`Somar mais 1 item do lote ${r.codigo}`}
                      >
                        <Plus className="w-3.5 h-3.5 text-[#9E7372]" />
                        <span>+1</span>
                      </button>

                      {podeReimprimir && onReimprimir && (
                        <button
                          type="button"
                          onClick={() => onReimprimir(r.lote)}
                          className="p-1.5 bg-[#F4EFEF] hover:bg-[#EAE1E0] text-[#505859] border border-[#E5DFDE] rounded-lg transition cursor-pointer"
                          title={`Reimprimir lote ${r.codigo}`}
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-xs uppercase tracking-wider font-bold text-[#7A8283]">
              Ordem Exata de Leitura ({itensAcumulados.length})
            </h4>
            <div className="rounded-xl border border-[#E5DFDE] bg-white divide-y divide-[#EDE7E6] max-h-72 overflow-y-auto">
              {itensAcumulados.map((registro, idx) => {
                const ocorrencia = (contagemPorCodigo.get(registro.lote.codigo) || 0) + 1;
                contagemPorCodigo.set(registro.lote.codigo, ocorrencia);

                return (
                  <div
                    key={registro.uid}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-bold text-[#9E7372] tabular-nums shrink-0">
                        #{idx + 1}
                      </span>
                      <span className="font-mono font-semibold text-[#3E4546] tabular-nums shrink-0">
                        {registro.lote.codigo}
                      </span>
                      <span className="text-[#505859] truncate">
                        {registro.lote.item?.trim() || registro.lote.responsavel}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {ocorrencia > 1 && (
                        <span className="text-[11px] font-semibold text-[#9E7372] mr-1">
                          {ocorrencia}ª leitura
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setLoteModal(registro.lote);
                          setModalCartaoAberto(true);
                        }}
                        className="p-1 rounded-md text-[#6E7677] hover:text-[#3E4546] hover:bg-[#F4EFEF] transition cursor-pointer"
                        title="Visualizar cartão do lote"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoverItemAcumulado(registro.uid)}
                        className="p-1 rounded-md text-[#8C3B3B] hover:bg-[#F9EDED] transition cursor-pointer"
                        title="Remover leitura"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {loteUnico && !possuiMultiplosLotes && (
        <div className="bg-[#FCFBFB] rounded-xl border border-[#E5DFDE] p-4 sm:p-6 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#3E4546]">
                  Lote Identificado{' '}
                  <span className="font-mono tabular-nums text-[#9E7372]">
                    {loteUnico.codigo}
                  </span>
                </h3>
                {modoAcumular && (
                  <p className="text-xs text-[#7A8283] mt-0.5">
                    1 QR Code lido · Leia mais um QR Code para acumular e gerar o link específico.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  handleLimparAcumulados();
                  setLoteEncontrado(null);
                  setLoteModal(null);
                  setModalCartaoAberto(false);
                  setCodigoManual('');
                }}
                className="px-3 py-1.5 text-xs font-semibold text-[#6E7677] hover:text-[#3E4546] hover:bg-[#F4EFEF] rounded-lg transition inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Nova leitura</span>
              </button>
            </div>

            <div className="border border-[#E5DFDE] rounded-xl bg-[#F8F5F5] p-2.5 sm:p-4">
              <CartaoPreviewResponsivo
                lote={loteUnico}
                nomeConsultorio={nomeConsultorio}
              />
            </div>

            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={handleCopiarLink}
                className="w-full py-2.5 px-4 bg-[#505859] hover:bg-[#3E4546] text-white text-sm font-semibold rounded-lg transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <LinkIcon className="w-4 h-4 text-[#CDA9A8]" />
                <span>Copiar link</span>
              </button>

              {!modoAcumular && (
                <button
                  type="button"
                  onClick={handleContinuarLendoEAcumular}
                  className="w-full py-2.5 px-4 bg-[#F4EFEF] hover:bg-[#EAE1E0] text-[#3E4546] border border-[#DCD4D3] text-xs sm:text-sm font-semibold rounded-lg transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Layers className="w-4 h-4 text-[#9E7372]" />
                  <span>Continuar lendo e acumular mais QR Codes</span>
                </button>
              )}

              <div
                className={`grid grid-cols-2 ${podeReimprimir ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-2`}
              >
                <button
                  type="button"
                  onClick={handleCopiarImg}
                  disabled={processandoExport}
                  className="py-2.5 px-3 bg-[#F4EFEF] hover:bg-[#EAE1E0] disabled:opacity-50 text-[#505859] border border-[#E5DFDE] text-xs font-semibold rounded-lg transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{processandoExport ? 'Processando...' : 'Copiar imagem'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopiarTexto}
                  className="py-2.5 px-3 bg-[#F4EFEF] hover:bg-[#EAE1E0] text-[#505859] border border-[#E5DFDE] text-xs font-semibold rounded-lg transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar texto</span>
                </button>

                <button
                  type="button"
                  onClick={handleBaixarImg}
                  disabled={processandoExport}
                  className="py-2.5 px-3 bg-[#F4EFEF] hover:bg-[#EAE1E0] disabled:opacity-50 text-[#505859] border border-[#E5DFDE] text-xs font-semibold rounded-lg transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Baixar imagem</span>
                </button>

                {podeReimprimir && onReimprimir && (
                  <button
                    type="button"
                    onClick={() => onReimprimir(loteUnico)}
                    className="py-2.5 px-3 bg-[#F4EFEF] hover:bg-[#EAE1E0] text-[#505859] border border-[#E5DFDE] text-xs font-semibold rounded-lg transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Reimprimir</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setLoteModal(loteUnico);
                  setModalCartaoAberto(true);
                }}
                className="w-full py-2 px-3 border border-[#E5DFDE] bg-white hover:bg-[#F8F5F5] text-[#505859] text-xs font-semibold rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-[#9E7372]" />
                <span>Abrir cartão completo no app</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {modalCartaoAberto && loteModal && (
        <ModalCartaoLote
          lote={loteModal}
          nomeConsultorio={nomeConsultorio}
          onClose={() => setModalCartaoAberto(false)}
        />
      )}
    </div>
  );
}

