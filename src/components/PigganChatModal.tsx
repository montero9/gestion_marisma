import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimalType, PigganAnimalRecord, PigganImportMeta } from '../types/marisma';
import { ApiService } from '../services/apiService';
import { PigganComparisonResult, PigganPdfStats } from '../utils/pigganComparison';
import { buildPigganChatContext } from '../utils/pigganChatContext';
import {
  exportHydratedTableCsv,
  formatHydratedTableAsText,
  HydratedChatTable,
  hydratePigganTableDirective,
} from '../utils/pigganChatTables';
import {
  Bot,
  Check,
  Copy,
  Download,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  User as UserIcon,
  X,
  AlertCircle,
} from 'lucide-react';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  metaInfo?: string;
}

interface PigganChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  especie: AnimalType;
  meta: PigganImportMeta | null;
  pigganAnimals: PigganAnimalRecord[];
  pdfStats: PigganPdfStats;
  comparison: PigganComparisonResult;
  campana: string;
  soloDentro: boolean;
  incluirSementales: boolean;
  incluirRastras: boolean;
}

/**
 * Renderiza texto inline seguro (negrita **...** y código `...`) sin usar innerHTML.
 */
const renderInlineText = (text: string): React.ReactNode[] => {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-bold text-gray-900">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code key={i} className="px-1 py-0.5 rounded bg-gray-100 text-gray-800 font-mono text-[11px]">
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
};

/**
 * Renderizador Markdown ligero y seguro (listas numeradas, viñetas, títulos y tablas).
 */
const SafeMarkdownContent: React.FC<{ content: string }> = ({ content }) => {
  const lines = (content || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const line = lines[idx].trimEnd();

    // Bloques vacíos
    if (!line.trim()) {
      idx++;
      continue;
    }

    // Tablas Markdown simples
    if (
      line.trim().startsWith('|') &&
      idx + 1 < lines.length &&
      /^\|?[\s:|-]+\|/.test(lines[idx + 1].trim())
    ) {
      const headerCells = line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());
      idx += 2; // saltar header y línea separadora
      const bodyRows: string[][] = [];
      while (idx < lines.length && lines[idx].trim().startsWith('|')) {
        const cells = lines[idx]
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
        bodyRows.push(cells);
        idx++;
      }

      blocks.push(
        <div key={`tbl_${idx}`} className="my-2 overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead className="bg-gray-100 text-gray-700 font-bold">
              <tr>
                {headerCells.map((h, ci) => (
                  <th key={ci} className="py-1.5 px-2.5 border-b border-gray-200 whitespace-nowrap">
                    {renderInlineText(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {bodyRows.map((row, ri) => (
                <tr key={ri} className="hover:bg-gray-50">
                  {row.map((cell, ci) => (
                    <td key={ci} className="py-1.5 px-2.5 text-gray-800">
                      {renderInlineText(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Títulos ### / ## / #
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <h4 key={`h_${idx}`} className="text-xs sm:text-sm font-extrabold text-gray-900 mt-3 mb-1">
          {renderInlineText(headingMatch[2])}
        </h4>
      );
      idx++;
      continue;
    }

    // Listas numeradas
    if (/^\d+\.\s+/.test(line.trim())) {
      const items: Array<{ num: string; text: string }> = [];
      while (idx < lines.length && /^\d+\.\s+/.test(lines[idx].trim())) {
        const m = lines[idx].trim().match(/^(\d+)\.\s+(.+)$/);
        if (m) items.push({ num: m[1], text: m[2] });
        idx++;
      }
      blocks.push(
        <ol key={`ol_${idx}`} className="my-1.5 space-y-1 pl-1">
          {items.map((it, li) => (
            <li key={li} className="flex items-start gap-2 text-xs leading-relaxed text-gray-800">
              <span className="font-bold text-[#008744] shrink-0 min-w-[1.25rem]">{it.num}.</span>
              <span>{renderInlineText(it.text)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Listas con viñetas
    if (/^[-*•]\s+/.test(line.trim())) {
      const items: string[] = [];
      while (idx < lines.length && /^[-*•]\s+/.test(lines[idx].trim())) {
        items.push(lines[idx].trim().replace(/^[-*•]\s+/, ''));
        idx++;
      }
      blocks.push(
        <ul key={`ul_${idx}`} className="my-1.5 space-y-1 list-disc pl-5 text-xs leading-relaxed text-gray-800">
          {items.map((it, li) => (
            <li key={li}>{renderInlineText(it)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Párrafo normal
    blocks.push(
      <p key={`p_${idx}`} className="text-xs leading-relaxed text-gray-800 my-1">
        {renderInlineText(line)}
      </p>
    );
    idx++;
  }

  return <div>{blocks}</div>;
};

const HydratedChatTableView: React.FC<{
  table: HydratedChatTable;
}> = ({ table }) => {
  const [copiedTable, setCopiedTable] = useState(false);

  const handleCopyTable = async () => {
    try {
      await navigator.clipboard.writeText(formatHydratedTableAsText(table));
      setCopiedTable(true);
      setTimeout(() => setCopiedTable(false), 2000);
    } catch {}
  };

  return (
    <div className="my-2.5 rounded-xl border border-emerald-200 bg-emerald-50/30 overflow-hidden">
      <div className="px-3 py-2 bg-emerald-50 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-extrabold text-emerald-950">{table.title}</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopyTable}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-emerald-200 hover:bg-emerald-100 text-[10px] font-bold text-emerald-800 transition"
          >
            {copiedTable ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            <span>{copiedTable ? 'Copiado' : 'Copiar lista'}</span>
          </button>
          <button
            type="button"
            onClick={() => exportHydratedTableCsv(table)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#008744] hover:bg-emerald-700 text-[10px] font-bold text-white transition"
          >
            <Download className="w-3 h-3" />
            <span>Excel/CSV</span>
          </button>
        </div>
      </div>

      {table.rows.length === 0 ? (
        <div className="p-3 text-xs text-gray-500">No hay registros en esta categoría.</div>
      ) : (
        <div className="overflow-x-auto max-h-80 overflow-y-auto bg-white">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead className="bg-gray-50 sticky top-0 text-gray-600 uppercase text-[10px]">
              <tr>
                {table.headers.map((h, i) => (
                  <th key={i} className="py-1.5 px-2.5 border-b border-gray-200 whitespace-nowrap font-bold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {table.rows.map((row, ri) => (
                <tr key={ri} className="hover:bg-gray-50">
                  {row.map((cell, ci) => (
                    <td
                      key={ci}
                      className={`py-1.5 px-2.5 ${
                        ci === 0 ? 'text-gray-400 font-semibold' : ci === 1 ? 'font-mono font-semibold text-gray-900' : 'text-gray-800'
                      }`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const PigganChatModal: React.FC<PigganChatModalProps> = ({
  isOpen,
  onClose,
  especie,
  meta,
  pigganAnimals,
  pdfStats,
  comparison,
  campana,
  soloDentro,
  incluirSementales,
  incluirRastras,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const quickPrompts = useMemo(() => {
    const base = [
      'Dame un listado numerado de los titulares que no tienen plaza en la adjudicación actual',
      'Resumen de titulares con discrepancias y animales con distinto titular',
      'Qué animales figuran registrados en Marisma pero faltan en el último PDF de PIGGAN',
    ];
    if (especie === 'EQUINO') {
      base.splice(2, 0, 'Listame los equinos en estado SUPUESTAMENTE LOCALIZADO agrupados por propietario');
    } else {
      base.splice(2, 0, 'Listado de bovinos sin constancia de vacuna de Lengua Azul por titular');
    }
    return base;
  }, [especie]);

  // Limpiar conversación si se cambia de especie mientras está cerrado
  useEffect(() => {
    setMessages([]);
    setErrorMsg(null);
  }, [especie]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSending) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSending, onClose]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  if (!isOpen) return null;

  const handleCopy = async (id: string, text: string) => {
    const cleaned = text.replace(/`?\[{2}\s*TABLA\s*:\s*([^\]\n]+)\]{2}`?/gi, (_m, arg) => {
      const hydrated = hydratePigganTableDirective({
        rawDirectiveArg: arg,
        especie,
        campana,
        pigganAnimals,
        comparison,
      });
      return hydrated ? `\n${formatHydratedTableAsText(hydrated)}\n` : _m;
    });
    try {
      await navigator.clipboard.writeText(cleaned);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // Silencioso si clipboard falla
    }
  };

  const renderAssistantBody = (content: string) => {
    const segments = content.split(/(`?\[{2}\s*TABLA\s*:[^\]\n]+\]{2}`?)/gi);
    return (
      <div className="space-y-1">
        {segments.map((seg, i) => {
          const match = seg.match(/^`?\[{2}\s*TABLA\s*:\s*([^\]\n]+)\]{2}`?$/i);
          if (match) {
            const table = hydratePigganTableDirective({
              rawDirectiveArg: match[1],
              especie,
              campana,
              pigganAnimals,
              comparison,
            });
            if (table) {
              return <HydratedChatTableView key={`tbl_dir_${i}`} table={table} />;
            }
          }
          if (!seg.trim()) return null;
          return <SafeMarkdownContent key={`md_${i}`} content={seg} />;
        })}
      </div>
    );
  };

  const handleSend = async (overrideText?: string) => {
    const prompt = (overrideText ?? input).trim();
    if (!prompt || isSending) return;

    setErrorMsg(null);
    if (!overrideText) setInput('');

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: prompt,
      timestamp: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setIsSending(true);

    try {
      // Combinar últimos prompts de usuario para mantener el foco de detalle animal en repreguntas
      const combinedQueryForContext = [
        ...messages.filter((m) => m.role === 'user').slice(-2).map((m) => m.content),
        prompt,
      ].join(' ');

      const { contextText, scopeNote } = buildPigganChatContext({
        especie,
        meta,
        pigganAnimals,
        pdfStats,
        comparison,
        campana,
        soloDentro,
        incluirSementales,
        incluirRastras,
        userQuery: combinedQueryForContext,
      });

      const apiMessages = nextHistory.map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const res = await ApiService.chatPiggan({
        contextText,
        messages: apiMessages,
      });

      const assistantMsg: ChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        timestamp: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
        metaInfo: `${res.model} · ${scopeNote}`,
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      const rawMsg = String(err?.message || '');
      const isTimeout = /504|timeout|aborted/i.test(rawMsg);
      setErrorMsg(
        isTimeout
          ? 'La IA tardó demasiado en responder (límite de tiempo del servidor / HTTP 504). Si estás pidiendo un listado muy grande, pide directamente la tabla completa o concreta un titular/filtro.'
          : rawMsg || 'No se pudo obtener respuesta de la IA.'
      );
    } finally {
      setIsSending(false);
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const activeFiltersSummary = [
    soloDentro ? 'Solo DENTRO' : 'Todas las plazas',
    incluirSementales ? '+ Sementales' : null,
    especie === 'EQUINO' && incluirRastras ? '+ Rastras' : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Asistente IA sobre datos de PIGGAN"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-4xl h-[88vh] max-h-[840px] flex flex-col overflow-hidden">
        {/* Cabecera */}
        <div className="bg-gradient-to-r from-slate-900 to-emerald-950 text-white px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-white/10 border border-white/15 shrink-0">
              <Bot className="w-5 h-5 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-extrabold tracking-tight">
                  Asistente IA · Consulta PIGGAN ({especie})
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-[10px] font-bold text-emerald-200">
                  {pigganAnimals.length} animales PDF
                </span>
              </div>
              <p className="text-[11px] text-slate-300 truncate">
                Campaña {campana} · {activeFiltersSummary}
                {meta?.archivoNombre ? ` · ${meta.archivoNombre}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                disabled={isSending}
                onClick={() => {
                  setMessages([]);
                  setErrorMsg(null);
                }}
                title="Limpiar conversación"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-slate-200 transition disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Nueva consulta</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar asistente IA"
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Cuerpo de conversación */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-slate-50">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center max-w-2xl mx-auto text-center space-y-5 py-6">
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-[#008744]">
                <MessageSquare className="w-7 h-7" />
              </div>
              <div>
                <h4 className="text-base font-extrabold text-gray-900">
                  Pregunta lo que necesites sobre el listado actual de {especie}
                </h4>
                <p className="text-xs text-gray-600 mt-1 max-w-lg mx-auto">
                  El asistente analiza únicamente los datos reales cargados de PIGGAN ({pigganAnimals.length} registros) cruzados con el censo de la campaña {campana} ({comparison.owners.length} titulares).
                </p>
              </div>

              <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                {quickPrompts.map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSend(q)}
                    className="p-3 rounded-xl bg-white border border-gray-200 hover:border-[#008744] hover:bg-emerald-50/40 transition shadow-xs group flex items-start gap-2.5"
                  >
                    <Sparkles className="w-4 h-4 text-[#008744] shrink-0 mt-0.5 group-hover:scale-110 transition-transform" />
                    <span className="text-xs font-semibold text-gray-700 group-hover:text-gray-900 leading-snug">
                      {q}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex items-start gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div className="w-8 h-8 rounded-full bg-[#008744] text-white flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
                    <Bot className="w-4 h-4" />
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 shadow-xs ${
                    msg.role === 'user'
                      ? 'bg-[#008744] text-white rounded-tr-sm'
                      : 'bg-white border border-gray-200 text-gray-800 rounded-tl-sm'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <p className="text-xs sm:text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  ) : (
                    renderAssistantBody(msg.content)
                  )}

                  <div
                    className={`mt-2 pt-1.5 border-t flex items-center justify-between gap-3 text-[10px] ${
                      msg.role === 'user'
                        ? 'border-white/20 text-emerald-100'
                        : 'border-gray-100 text-gray-400'
                    }`}
                  >
                    <span className="truncate">
                      {msg.timestamp}
                      {msg.metaInfo ? ` · ${msg.metaInfo}` : ''}
                    </span>

                    {msg.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.id, msg.content)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-gray-100 hover:bg-gray-200 text-gray-600 font-semibold transition shrink-0"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3 h-3 text-[#008744]" />
                            <span className="text-[#008744]">Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copiar</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {msg.role === 'user' && (
                  <div className="w-8 h-8 rounded-full bg-slate-800 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
                    <UserIcon className="w-4 h-4" />
                  </div>
                )}
              </div>
            ))
          )}

          {isSending && (
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-[#008744] text-white flex items-center justify-center shrink-0">
                <Loader2 className="w-4 h-4 animate-spin" />
              </div>
              <div className="bg-white border border-gray-200 rounded-2xl rounded-tl-sm px-4 py-3 text-xs text-gray-600 flex items-center gap-2 shadow-xs">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#008744]" />
                <span>Analizando el listado y redactando respuesta...</span>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Caja de entrada inferior */}
        <div className="p-3 sm:p-4 bg-white border-t border-gray-200 shrink-0">
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              rows={2}
              value={input}
              disabled={isSending}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder="Escribe tu consulta sobre titulares, animales, plazas o discrepancias... (Enter para enviar · Shift+Enter nueva línea)"
              className="flex-1 resize-none rounded-xl border border-gray-300 px-3.5 py-2.5 text-xs sm:text-sm focus:ring-2 focus:ring-[#008744] focus:border-[#008744] outline-none disabled:bg-gray-50"
            />
            <button
              type="button"
              disabled={isSending || !input.trim()}
              onClick={() => handleSend()}
              className="px-4 py-3 rounded-xl bg-[#008744] hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 shadow-sm transition disabled:opacity-50 shrink-0"
            >
              {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span className="hidden sm:inline">Enviar</span>
            </button>
          </div>
          <p className="mt-1.5 text-[10px] text-gray-400">
            Los datos reales del censo no se modifican desde este chat.
          </p>
        </div>
      </div>
    </div>
  );
};
