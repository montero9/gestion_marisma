import React, { useEffect, useState } from 'react';
import { PigganAiConfig, PigganAiProvider } from '../types/marisma';
import { ApiService } from '../services/apiService';
import {
  Bot,
  Key,
  Globe,
  Cpu,
  CheckCircle,
  AlertCircle,
  Loader2,
  ShieldCheck,
  Sparkles,
  Eye,
  EyeOff,
  Save,
  PlugZap,
} from 'lucide-react';

const PROVIDER_META: Record<
  PigganAiProvider,
  {
    label: string;
    description: string;
    defaultModel: string;
    suggestedModels: string[];
    defaultUrlHint: string;
  }
> = {
  gemini: {
    label: 'Google Gemini',
    description: 'Excelente relación velocidad/coste y gran capacidad multimodal para PDFs.',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    defaultUrlHint: 'https://generativelanguage.googleapis.com/v1beta (opcional)',
  },
  openai: {
    label: 'OpenAI (GPT)',
    description: 'Modelos GPT-4o / GPT-4.1 con alta precisión en extracción JSON estructurada.',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
    defaultUrlHint: 'https://api.openai.com/v1 (opcional)',
  },
  anthropic: {
    label: 'Anthropic Claude',
    description: 'Muy robusto interpretando tablas densas y documentos complejos.',
    defaultModel: 'claude-3-5-sonnet-latest',
    suggestedModels: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest', 'claude-3-7-sonnet-latest'],
    defaultUrlHint: 'https://api.anthropic.com (opcional)',
  },
  openai_compatible: {
    label: 'API Compatible OpenAI (OpenRouter / Groq / Local)',
    description: 'Conecta cualquier API compatible con OpenAI Chat Completions.',
    defaultModel: 'openai/gpt-4o-mini',
    suggestedModels: [
      'openai/gpt-4o-mini',
      'google/gemini-3.1-flash-lite',
      'google/gemini-2.5-flash-lite',
      'openai/gpt-5-mini',
      'llama-3.3-70b-versatile',
      'qwen2.5:14b',
    ],
    defaultUrlHint: 'Ej. https://openrouter.ai/api/v1 o https://api.groq.com/openai/v1',
  },
};

interface PigganAiConfigPanelProps {
  onConfigUpdated?: (hasApiKey: boolean, config: PigganAiConfig) => void;
}

export const PigganAiConfigPanel: React.FC<PigganAiConfigPanelProps> = ({ onConfigUpdated }) => {
  const [config, setConfig] = useState<PigganAiConfig>({
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    baseUrl: '',
    apiKey: '',
  });
  const [hasStoredKey, setHasStoredKey] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    setSaveSuccess(false);
    setTestResult(null);
    try {
      const data = await ApiService.getPigganAiConfig();
      setConfig({
        provider: data.provider || 'gemini',
        model: data.model || PROVIDER_META[data.provider || 'gemini'].defaultModel,
        baseUrl: data.baseUrl || '',
        apiKey: data.apiKey || '',
      });
      setHasStoredKey(Boolean(data.hasApiKey));
      onConfigUpdated?.(Boolean(data.hasApiKey), data);
    } catch (err: any) {
      setErrorMsg(err.message || 'No se pudo cargar la configuración de IA.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleProviderChange = (nextProvider: PigganAiProvider) => {
    setSaveSuccess(false);
    setTestResult(null);
    setConfig((prev) => ({
      ...prev,
      provider: nextProvider,
      model: PROVIDER_META[nextProvider].defaultModel,
      baseUrl: nextProvider === 'openai_compatible' ? prev.baseUrl || 'https://openrouter.ai/api/v1' : '',
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setErrorMsg(null);
    setSaveSuccess(false);
    try {
      await ApiService.savePigganAiConfig(config);
      setSaveSuccess(true);
      await loadConfig();
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al guardar la configuración de IA.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTest = async () => {
    setIsTesting(true);
    setTestResult(null);
    setErrorMsg(null);
    try {
      const res = await ApiService.testPigganAiConfig(config);
      setTestResult({ success: true, message: res.message });
    } catch (err: any) {
      setTestResult({ success: false, message: err.message || 'Falló la conexión con el proveedor de IA.' });
    } finally {
      setIsTesting(false);
    }
  };

  const activeMeta = PROVIDER_META[config.provider];

  if (isLoading) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-8 flex items-center justify-center gap-3 text-gray-600 shadow-sm">
        <Loader2 className="w-5 h-5 animate-spin text-[#008744]" />
        <span className="text-sm font-medium">Cargando configuración de API de Inteligencia Artificial...</span>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="bg-gradient-to-r from-[#008744] to-emerald-700 px-6 py-4 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-white/15 rounded-lg">
            <Bot className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold">API de Inteligencia Artificial · Módulo PIGGAN</h3>
            <p className="text-xs text-emerald-100">
              Cambia en cualquier momento el proveedor, modelo y clave para analizar los PDFs de Equino y Bovino.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-xs bg-white/15 px-3 py-1.5 rounded-full font-semibold self-start sm:self-center">
          <ShieldCheck className="w-4 h-4" />
          <span>{hasStoredKey ? 'API Key guardada y cifrada' : 'Sin API Key guardada'}</span>
        </div>
      </div>

      <form onSubmit={handleSave} className="p-6 space-y-6">
        {errorMsg && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-red-800 text-xs sm:text-sm font-medium">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {saveSuccess && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2 text-emerald-800 text-xs sm:text-sm font-semibold">
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Configuración de IA guardada y cifrada correctamente en la base de datos.</span>
          </div>
        )}

        {testResult && (
          <div
            className={`p-3 rounded-lg border flex items-center gap-2 text-xs sm:text-sm font-semibold ${
              testResult.success
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {testResult.success ? (
              <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{testResult.message}</span>
          </div>
        )}

        {/* Selector de proveedor */}
        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-2">
            Proveedor de Inteligencia Artificial
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {(Object.keys(PROVIDER_META) as PigganAiProvider[]).map((provKey) => {
              const meta = PROVIDER_META[provKey];
              const active = config.provider === provKey;
              return (
                <button
                  key={provKey}
                  type="button"
                  onClick={() => handleProviderChange(provKey)}
                  className={`text-left p-3.5 rounded-xl border transition ${
                    active
                      ? 'border-[#008744] bg-emerald-50/70 ring-2 ring-[#008744]/20'
                      : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs sm:text-sm font-bold ${active ? 'text-[#008744]' : 'text-gray-800'}`}>
                      {meta.label}
                    </span>
                    {active && <Sparkles className="w-4 h-4 text-[#008744] shrink-0" />}
                  </div>
                  <p className="mt-1 text-[11px] text-gray-500 leading-snug">{meta.description}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Modelo */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
              <Cpu className="w-3.5 h-3.5 text-[#008744]" />
              <span>Modelo</span>
            </label>
            <input
              type="text"
              required
              value={config.model}
              onChange={(e) => setConfig((prev) => ({ ...prev, model: e.target.value }))}
              placeholder={activeMeta.defaultModel}
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-[#008744] focus:border-[#008744] outline-none"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {activeMeta.suggestedModels.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, model: m }))}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono border transition ${
                    config.model === m
                      ? 'bg-[#008744] text-white border-[#008744]'
                      : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {/* API Key */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
              <Key className="w-3.5 h-3.5 text-[#008744]" />
              <span>API Key / Token secreto</span>
            </label>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={config.apiKey}
                onChange={(e) => setConfig((prev) => ({ ...prev, apiKey: e.target.value }))}
                placeholder={hasStoredKey ? '•••••••• (dejar igual para conservar la actual)' : 'Pega aquí tu API Key'}
                className="w-full pl-3.5 pr-10 py-2 border border-gray-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-[#008744] focus:border-[#008744] outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                title={showKey ? 'Ocultar clave' : 'Mostrar clave'}
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-gray-500">
              Se cifra con AES-256-GCM en el servidor antes de almacenarse en la tabla <code className="bg-gray-100 px-1 rounded">settings</code>.
            </p>
          </div>

          {/* URL Base opcional */}
          <div className="md:col-span-2">
            <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
              <Globe className="w-3.5 h-3.5 text-[#008744]" />
              <span>
                URL Base de la API {config.provider === 'openai_compatible' ? '(Obligatoria)' : '(Opcional · proxy o endpoint alternativo)'}
              </span>
            </label>
            <input
              type="url"
              required={config.provider === 'openai_compatible'}
              value={config.baseUrl || ''}
              onChange={(e) => setConfig((prev) => ({ ...prev, baseUrl: e.target.value }))}
              placeholder={activeMeta.defaultUrlHint}
              className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-[#008744] focus:border-[#008744] outline-none"
            />
          </div>
        </div>

        <div className="pt-2 border-t border-gray-100 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            disabled={isTesting || isSaving}
            onClick={handleTest}
            className="flex items-center gap-2 px-4 py-2 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 font-bold text-sm transition disabled:opacity-50"
          >
            {isTesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />}
            <span>{isTesting ? 'Probando conexión...' : 'Probar conexión'}</span>
          </button>

          <button
            type="submit"
            disabled={isSaving || isTesting}
            className="flex items-center gap-2 px-5 py-2 rounded-lg bg-[#008744] hover:bg-emerald-700 text-white font-bold text-sm shadow-sm transition disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{isSaving ? 'Guardando...' : 'Guardar Configuración IA'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
