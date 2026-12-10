'use client';

import React, { useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  Bot,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Clock,
  ExternalLink,
  ImageOff,
  Send,
  Sparkles,
  Share2,
  ShieldCheck,
  Webhook,
  Unlink,
  Loader2,
  XCircle,
  Check,
} from 'lucide-react';
import {
  AutomationLog,
  AutomationSettings,
  PinterestBoard,
  PinterestPinJob,
  Product,
  PublicPinterestConnectionStatus,
} from '@/lib/types';
import { Button } from '@/components/ui/Button';

interface AutomationCenterClientProps {
  initialSettings: AutomationSettings;
  amazonStatus: {
    configured: boolean;
    marketplace: string;
    partnerTag: string;
    apiVersion: string;
  };
  aiStatus: {
    configured: boolean;
    provider: 'openai' | 'gemini' | 'none';
    model: string;
  };
  n8nStatus: {
    inboundSecretConfigured: boolean;
    outboundWebhookConfigured: boolean;
    outboundWebhookUrl: string;
    lastHeartbeatAt: string | null;
    inboundEndpointPath: string;
  };
  initialPinterest: PublicPinterestConnectionStatus;
  initialBoards: PinterestBoard[];
  initialQuota: {
    istDateKey: string;
    publishedToday: number;
    maxPerDay: number;
    remainingToday: number;
  };
  initialPinJobs: PinterestPinJob[];
  initialLogs: AutomationLog[];
  products: Product[];
}

export function AutomationCenterClient({
  initialSettings,
  amazonStatus,
  aiStatus,
  n8nStatus,
  initialPinterest,
  initialBoards,
  initialQuota,
  initialPinJobs,
  initialLogs,
  products,
}: AutomationCenterClientProps) {
  const [settings, setSettings] = useState<AutomationSettings>(initialSettings);
  const [pinterest, setPinterest] = useState<PublicPinterestConnectionStatus>(initialPinterest);
  const [boards, setBoards] = useState<PinterestBoard[]>(initialBoards);
  const [quota, setQuota] = useState(initialQuota);
  const [pinJobs, setPinJobs] = useState<PinterestPinJob[]>(initialPinJobs);
  const [logs, setLogs] = useState<AutomationLog[]>(initialLogs);
  const [n8nLastHeartbeat, setN8nLastHeartbeat] = useState<string | null>(n8nStatus.lastHeartbeatAt);

  // Form / UI states
  const [savingSettings, setSavingSettings] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [syncingBoards, setSyncingBoards] = useState(false);
  const [workingJobId, setWorkingJobId] = useState<string | null>(null);
  const [selectedProductForPin, setSelectedProductForPin] = useState<string>(
    products.find((p) => p.is_published)?.id || products[0]?.id || ''
  );
  const [selectedProductForEnrich, setSelectedProductForEnrich] = useState<string>(
    products[0]?.id || ''
  );
  const [enriching, setEnriching] = useState(false);
  const [generatingPin, setGeneratingPin] = useState(false);
  const [pinFilter, setPinFilter] = useState<'all' | 'pending_approval' | 'scheduled' | 'published' | 'failed'>('all');
  const [logFilter, setLogFilter] = useState<'all' | 'error' | 'warning' | 'success'>('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const publishedProducts = useMemo(
    () => products.filter((p) => p.is_published),
    [products]
  );

  const filteredPins = useMemo(() => {
    if (pinFilter === 'all') return pinJobs;
    if (pinFilter === 'scheduled') {
      return pinJobs.filter((j) => j.status === 'scheduled' || j.status === 'approved');
    }
    return pinJobs.filter((j) => j.status === pinFilter);
  }, [pinJobs, pinFilter]);

  const filteredLogs = useMemo(() => {
    if (logFilter === 'all') return logs;
    return logs.filter((l) => l.status === logFilter);
  }, [logs, logFilter]);

  const refreshStatus = async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/automation/status');
      const data = await res.json();
      if (res.ok && data.success) {
        setSettings(data.settings);
        setPinterest(data.pinterest);
        setBoards(data.boards || []);
        setQuota(data.quota);
        setPinJobs(data.pinJobs || []);
        setLogs(data.logs || []);
        setN8nLastHeartbeat(data.n8n?.lastHeartbeatAt || null);
      }
    } finally {
      setRefreshing(false);
    }
  };

  const handleSaveSettings = async (overridePatch?: Partial<AutomationSettings>) => {
    setSavingSettings(true);
    setFeedback(null);
    const payload = overridePatch ? { ...settings, ...overridePatch } : settings;

    try {
      const res = await fetch('/api/automation/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Failed to update settings.' });
        return;
      }
      setSettings(data.settings);
      setFeedback({ type: 'success', text: 'Automation settings saved.' });
      await refreshStatus();
    } catch {
      setFeedback({ type: 'error', text: 'Network error while saving settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTogglePause = async () => {
    await handleSaveSettings({ automation_paused: !settings.automation_paused });
  };

  const handleBoardAction = async (
    action: 'sync' | 'select' | 'disconnect',
    boardId?: string
  ) => {
    setSyncingBoards(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/pinterest/boards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, boardId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Pinterest action failed.' });
        return;
      }
      setFeedback({
        type: 'success',
        text:
          action === 'disconnect'
            ? 'Pinterest Business account disconnected.'
            : action === 'select'
            ? 'Default Pinterest board updated.'
            : `Synced ${data.boards?.length || 0} Pinterest board(s).`,
      });
      await refreshStatus();
    } catch {
      setFeedback({ type: 'error', text: 'Network error communicating with Pinterest API.' });
    } finally {
      setSyncingBoards(false);
    }
  };

  const handleEnrichAction = async (action: 'amazon_enrich' | 'ai_description') => {
    if (!selectedProductForEnrich) return;
    setEnriching(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/automation/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, productId: selectedProductForEnrich }),
      });
      const data = await res.json();
      if (data.success) {
        setFeedback({
          type: 'success',
          text:
            action === 'amazon_enrich'
              ? 'Product enriched from Amazon Creators API.'
              : 'Original product description generated via AI.',
        });
      } else {
        setFeedback({
          type: 'error',
          text: data.reason || data.error || 'Enrichment skipped or not configured.',
        });
      }
      await refreshStatus();
    } catch {
      setFeedback({ type: 'error', text: 'Network error during enrichment.' });
    } finally {
      setEnriching(false);
    }
  };

  const handleGeneratePin = async () => {
    if (!selectedProductForPin) return;
    setGeneratingPin(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/automation/pins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate',
          productId: selectedProductForPin,
          boardId: settings.default_pinterest_board_id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Failed to generate Pin draft.' });
        return;
      }
      setFeedback({
        type: 'success',
        text: data.duplicatePrevented
          ? 'Existing Pin job already exists in queue (duplicate prevented).'
          : `Pin draft generated (${data.job.status.replace('_', ' ')}).`,
      });
      await refreshStatus();
    } catch {
      setFeedback({ type: 'error', text: 'Network error generating Pin draft.' });
    } finally {
      setGeneratingPin(false);
    }
  };

  const handlePinAction = async (
    jobId: string,
    action: 'approve' | 'publish_now' | 'retry' | 'reject',
    job?: PinterestPinJob
  ) => {
    setWorkingJobId(jobId);
    setFeedback(null);
    try {
      const res = await fetch('/api/automation/pins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          jobId,
          ...(action === 'approve' && job
            ? {
                pin_title: job.pin_title,
                pin_description: job.pin_description,
                board_id: job.board_id,
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || `Pin ${action} failed.` });
      } else {
        setFeedback({
          type: 'success',
          text:
            action === 'approve'
              ? 'Pin approved & scheduled in Asia/Kolkata slot.'
              : action === 'reject'
              ? 'Pin rejected.'
              : data.job?.status === 'published'
              ? `Published to Pinterest (Pin ID: ${data.job.pinterest_pin_id}).`
              : data.job?.last_error || 'Pin queued.',
        });
      }
      await refreshStatus();
    } catch {
      setFeedback({ type: 'error', text: `Network error during Pin ${action}.` });
    } finally {
      setWorkingJobId(null);
    }
  };

  const handleDispatchScheduled = async () => {
    setDispatching(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/automation/pins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'dispatch_due' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Dispatch run failed.' });
      } else {
        setFeedback({
          type: 'success',
          text: data.skippedReason
            ? data.skippedReason
            : `Scheduler run complete: ${data.published} published, ${data.failed} failed.`,
        });
      }
      await refreshStatus();
    } finally {
      setDispatching(false);
    }
  };

  const handleN8nPing = async () => {
    setFeedback(null);
    try {
      const res = await fetch('/api/webhooks/n8n', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ping' }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ type: 'success', text: 'n8n webhook endpoint verified & heartbeat recorded.' });
        await refreshStatus();
      } else {
        setFeedback({ type: 'error', text: data.error || 'n8n ping failed.' });
      }
    } catch {
      setFeedback({ type: 'error', text: 'Failed to reach n8n endpoint.' });
    }
  };

  const updateJobLocal = (jobId: string, patch: Partial<PinterestPinJob>) => {
    setPinJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, ...patch } : j)));
  };

  return (
    <div className="space-y-8">
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-softborder">
        <div>
          <span className="text-xs uppercase tracking-widest text-terracotta font-semibold block">
            Automation Control Plane
          </span>
          <h1 className="font-editorial text-3xl font-medium text-charcoal flex items-center gap-2.5">
            <Bot className="w-7 h-7 text-terracotta" />
            <span>Automation Center</span>
          </h1>
          <p className="text-xs text-warmgrey mt-1">
            Manage Amazon enrichment, AI descriptions, n8n workflows, and Pinterest Business publishing (max {quota.maxPerDay}/day in {settings.timezone}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="px-3.5 py-2 bg-purewhite border border-softborder rounded-sm text-xs flex items-center gap-2">
            <Clock className="w-4 h-4 text-sage-700" />
            <span>
              Today ({quota.istDateKey} IST):{' '}
              <strong className="text-charcoal">
                {quota.publishedToday} / {quota.maxPerDay} Pins
              </strong>
            </span>
          </div>

          <button
            type="button"
            onClick={handleTogglePause}
            disabled={savingSettings}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-sm text-xs uppercase font-semibold transition-colors ${
              settings.automation_paused
                ? 'bg-sage text-purewhite hover:bg-sage-600'
                : 'bg-terracotta text-purewhite hover:bg-terracotta-600'
            }`}
          >
            {settings.automation_paused ? (
              <>
                <PlayCircle className="w-4 h-4" />
                <span>Resume Automation</span>
              </>
            ) : (
              <>
                <PauseCircle className="w-4 h-4" />
                <span>Pause Automation</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDispatchScheduled}
            disabled={dispatching || settings.automation_paused}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-charcoal text-purewhite rounded-sm text-xs font-semibold hover:bg-charcoal-600 disabled:opacity-50"
          >
            {dispatching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span>Dispatch Due Pins</span>
          </button>

          <button
            type="button"
            onClick={refreshStatus}
            disabled={refreshing}
            className="p-2 bg-purewhite border border-softborder rounded-sm text-charcoal hover:bg-ivory-100"
            title="Refresh status"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {settings.automation_paused && (
        <div className="p-4 bg-amber-50 border border-amber-200 text-amber-900 rounded-sm text-xs flex items-center gap-2">
          <PauseCircle className="w-4 h-4 flex-shrink-0 text-amber-700" />
          <span>
            <strong>Automation Paused:</strong> Scheduled Pin publishing, auto-Pin generation, and inbound n8n execution webhooks are paused until resumed.
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={`p-4 rounded-sm border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-sage-50 border-sage-200 text-sage-800'
              : 'bg-terracotta-50 border-terracotta-200 text-terracotta'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ===================================================================
          INTEGRATION STATUS CARDS
      =================================================================== */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        {/* 1. Amazon Creators API */}
        <div className="bg-purewhite p-5 rounded-sm border border-softborder shadow-subtle space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-lg text-charcoal font-medium">Amazon API</h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                amazonStatus.configured
                  ? 'bg-sage-100 text-sage-800'
                  : 'bg-ivory-200 text-charcoal/70'
              }`}
            >
              {amazonStatus.configured ? 'Connected' : 'Not Configured'}
            </span>
          </div>
          <p className="text-[11px] text-charcoal/75 leading-relaxed">
            Marketplace: <code>{amazonStatus.marketplace}</code> • Tag:{' '}
            <code>{amazonStatus.partnerTag}</code>
          </p>
          <div className="pt-2 border-t border-softborder/60 space-y-2">
            <select
              value={selectedProductForEnrich}
              onChange={(e) => setSelectedProductForEnrich(e.target.value)}
              className="w-full bg-ivory-50 border border-softborder p-1.5 rounded-sm text-[11px]"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name || `Draft (${p.asin || p.id})`}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={enriching || !selectedProductForEnrich}
              onClick={() => handleEnrichAction('amazon_enrich')}
              className="w-full py-1.5 px-3 bg-ivory-100 hover:bg-ivory-200 border border-softborder rounded-sm text-[11px] font-semibold text-charcoal"
            >
              Enrich Selected Product
            </button>
          </div>
        </div>

        {/* 2. AI Content Engine */}
        <div className="bg-purewhite p-5 rounded-sm border border-softborder shadow-subtle space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-lg text-charcoal font-medium">AI Copy Engine</h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                aiStatus.configured
                  ? 'bg-sage-100 text-sage-800'
                  : 'bg-ivory-200 text-charcoal/70'
              }`}
            >
              {aiStatus.configured ? aiStatus.provider : 'Key Missing'}
            </span>
          </div>
          <p className="text-[11px] text-charcoal/75 leading-relaxed">
            {aiStatus.configured
              ? `Using ${aiStatus.provider} (${aiStatus.model}) for original product & Pin copy.`
              : 'Set OPENAI_API_KEY or GEMINI_API_KEY to enable original AI product descriptions.'}
          </p>
          <div className="pt-2 border-t border-softborder/60">
            <button
              type="button"
              disabled={enriching || !selectedProductForEnrich}
              onClick={() => handleEnrichAction('ai_description')}
              className="w-full py-1.5 px-3 bg-ivory-100 hover:bg-ivory-200 border border-softborder rounded-sm text-[11px] font-semibold text-charcoal inline-flex items-center justify-center gap-1"
            >
              <Sparkles className="w-3 h-3 text-terracotta" />
              <span>Generate AI Description</span>
            </button>
          </div>
        </div>

        {/* 3. n8n Integration Status */}
        <div className="bg-purewhite p-5 rounded-sm border border-softborder shadow-subtle space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-lg text-charcoal font-medium flex items-center gap-1.5">
              <Webhook className="w-4 h-4 text-terracotta" />
              <span>n8n Status</span>
            </h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                n8nStatus.inboundSecretConfigured
                  ? 'bg-sage-100 text-sage-800'
                  : 'bg-terracotta-100 text-terracotta'
              }`}
            >
              {n8nStatus.inboundSecretConfigured ? 'Secured' : 'Secret Missing'}
            </span>
          </div>
          <div className="text-[11px] text-charcoal/80 space-y-1">
            <p>
              Endpoint: <code className="bg-ivory-100 px-1 rounded">{n8nStatus.inboundEndpointPath}</code>
            </p>
            <p className="text-warmgrey">
              Last Heartbeat:{' '}
              {n8nLastHeartbeat
                ? `${new Date(n8nLastHeartbeat).toLocaleString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                  })} IST`
                : 'No ping yet'}
            </p>
          </div>
          <div className="pt-2 border-t border-softborder/60">
            <button
              type="button"
              onClick={handleN8nPing}
              className="w-full py-1.5 px-3 bg-ivory-100 hover:bg-ivory-200 border border-softborder rounded-sm text-[11px] font-semibold text-charcoal"
            >
              Test n8n Endpoint Heartbeat
            </button>
          </div>
        </div>

        {/* 4. Pinterest Business Account */}
        <div className="bg-purewhite p-5 rounded-sm border border-softborder shadow-subtle space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-lg text-charcoal font-medium flex items-center gap-1.5">
              <Share2 className="w-4 h-4 text-[#E60023]" />
              <span>Pinterest API</span>
            </h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                pinterest.connected
                  ? 'bg-sage-100 text-sage-800'
                  : pinterest.status === 'expired'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-ivory-200 text-charcoal/70'
              }`}
            >
              {pinterest.connected
                ? 'Connected'
                : pinterest.status === 'not_configured'
                ? 'OAuth Unconfigured'
                : pinterest.status}
            </span>
          </div>

          {pinterest.connected ? (
            <div className="space-y-2 text-[11px]">
              <p className="text-charcoal font-medium">
                Account: {pinterest.username || 'Pinterest Business'}
              </p>
              <select
                value={settings.default_pinterest_board_id || ''}
                onChange={(e) => handleBoardAction('select', e.target.value)}
                disabled={syncingBoards}
                className="w-full bg-ivory-50 border border-softborder p-1.5 rounded-sm text-[11px]"
              >
                <option value="">Select target board...</option>
                {boards.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.privacy})
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={syncingBoards}
                  onClick={() => handleBoardAction('sync')}
                  className="flex-1 py-1.5 px-2 bg-ivory-100 hover:bg-ivory-200 border border-softborder rounded-sm font-semibold"
                >
                  Sync Boards
                </button>
                <button
                  type="button"
                  disabled={syncingBoards}
                  onClick={() => handleBoardAction('disconnect')}
                  className="py-1.5 px-2 bg-terracotta-50 hover:bg-terracotta-100 border border-terracotta-200 text-terracotta rounded-sm inline-flex items-center gap-1 font-semibold"
                >
                  <Unlink className="w-3 h-3" />
                  <span>Disconnect</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2 text-[11px]">
              <p className="text-warmgrey leading-relaxed">
                {pinterest.configured
                  ? 'Connect your official Pinterest Business account via OAuth 2.0.'
                  : 'Set PINTEREST_CLIENT_ID and PINTEREST_CLIENT_SECRET in environment variables.'}
              </p>
              <a
                href="/api/pinterest/oauth/start"
                className="w-full py-2 px-3 bg-[#E60023] text-purewhite rounded-sm font-semibold hover:bg-[#c9001f] transition-colors flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Connect Pinterest Business</span>
              </a>
            </div>
          )}
        </div>
      </div>

      {/* ===================================================================
          EXACT AUTOMATION SETTINGS PANEL
      =================================================================== */}
      <div className="bg-purewhite p-6 rounded-sm border border-softborder shadow-subtle space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-softborder">
          <div>
            <h2 className="font-editorial text-xl font-medium text-charcoal">
              Product & Pinterest Automation Settings
            </h2>
            <p className="text-xs text-warmgrey mt-0.5">
              Default safety policy: Auto-import enabled, Auto-Pinterest disabled, spaced schedule in <strong>Asia/Kolkata</strong>, max 3 Pins/day, manual approval required.
            </p>
          </div>
          <Button
            type="button"
            variant="primary"
            disabled={savingSettings}
            onClick={() => handleSaveSettings()}
          >
            {savingSettings ? 'Saving...' : 'Save Settings'}
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 text-xs">
          <label className="flex items-start gap-3 p-3.5 bg-ivory-50 rounded-sm border border-softborder cursor-pointer">
            <input
              type="checkbox"
              checked={settings.auto_product_import_enabled}
              onChange={(e) =>
                setSettings({ ...settings, auto_product_import_enabled: e.target.checked })
              }
              className="mt-0.5"
            />
            <div>
              <strong className="text-charcoal block">Automatic Product Importing</strong>
              <span className="text-[11px] text-warmgrey">
                Default: ENABLED. Allows automated n8n batch link imports as drafts.
              </span>
            </div>
          </label>

          <label className="flex items-start gap-3 p-3.5 bg-ivory-50 rounded-sm border border-softborder cursor-pointer">
            <input
              type="checkbox"
              checked={settings.auto_pinterest_publish_enabled}
              onChange={(e) =>
                setSettings({ ...settings, auto_pinterest_publish_enabled: e.target.checked })
              }
              className="mt-0.5"
            />
            <div>
              <strong className="text-charcoal block">Automatic Pinterest Publishing</strong>
              <span className="text-[11px] text-warmgrey">
                Default: DISABLED. When off, Pins never publish without manual admin approval.
              </span>
            </div>
          </label>

          <label className="flex items-start gap-3 p-3.5 bg-ivory-50 rounded-sm border border-softborder cursor-pointer">
            <input
              type="checkbox"
              checked={settings.require_manual_approval}
              onChange={(e) =>
                setSettings({ ...settings, require_manual_approval: e.target.checked })
              }
              className="mt-0.5"
            />
            <div>
              <strong className="text-charcoal block">Manual Approval Required</strong>
              <span className="text-[11px] text-warmgrey">
                Default: REQUIRED. Holds generated Pins in Approval Queue before publishing.
              </span>
            </div>
          </label>

          <div className="p-3.5 bg-ivory-50 rounded-sm border border-softborder space-y-1.5">
            <label className="font-semibold text-charcoal block uppercase tracking-wider text-[10px]">
              Publishing Schedule ({settings.timezone})
            </label>
            <select
              value={settings.publishing_schedule}
              onChange={() =>
                setSettings({ ...settings, publishing_schedule: 'spaced_throughout_day' })
              }
              className="w-full bg-purewhite border border-softborder p-2 rounded-sm text-xs"
            >
              <option value="spaced_throughout_day">
                Spaced Throughout the Day (10:00, 14:30, 19:30 IST)
              </option>
            </select>
          </div>

          <div className="p-3.5 bg-ivory-50 rounded-sm border border-softborder space-y-1.5">
            <label className="font-semibold text-charcoal block uppercase tracking-wider text-[10px]">
              Max Pinterest Pins Per Day (Hard Cap: 3)
            </label>
            <select
              value={settings.max_pins_per_day}
              onChange={(e) =>
                setSettings({ ...settings, max_pins_per_day: Number(e.target.value) })
              }
              className="w-full bg-purewhite border border-softborder p-2 rounded-sm text-xs"
            >
              <option value={1}>1 Pin per day</option>
              <option value={2}>2 Pins per day</option>
              <option value={3}>3 Pins per day (Default Max)</option>
            </select>
          </div>

          <div className="p-3.5 bg-ivory-50 rounded-sm border border-softborder space-y-1.5">
            <label className="font-semibold text-charcoal block uppercase tracking-wider text-[10px]">
              Outbound n8n Webhook URL
            </label>
            <input
              type="url"
              value={settings.n8n_webhook_url || ''}
              onChange={(e) =>
                setSettings({ ...settings, n8n_webhook_url: e.target.value })
              }
              placeholder="https://your-n8n-instance/webhook/homely"
              className="w-full bg-purewhite border border-softborder p-2 rounded-sm text-xs font-mono"
            />
          </div>
        </div>
      </div>

      {/* ===================================================================
          PINTEREST APPROVAL QUEUE & PIN PREVIEW
      =================================================================== */}
      <div className="bg-purewhite rounded-sm border border-softborder shadow-subtle overflow-hidden">
        <div className="p-5 border-b border-softborder flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-ivory-50/70">
          <div>
            <h2 className="font-editorial text-xl font-medium text-charcoal flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-sage-700" />
              <span>Pinterest Pin Approval Queue ({pinJobs.length})</span>
            </h2>
            <p className="text-xs text-warmgrey mt-0.5">
              Review generated Pin titles, descriptions, verified images, and HOMELY destination URLs before publishing.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedProductForPin}
              onChange={(e) => setSelectedProductForPin(e.target.value)}
              className="bg-purewhite border border-softborder px-3 py-2 rounded-sm text-xs max-w-xs"
            >
              {publishedProducts.length === 0 && (
                <option value="">No published products yet</option>
              )}
              {publishedProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name || p.slug}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="primary"
              disabled={generatingPin || !selectedProductForPin}
              onClick={handleGeneratePin}
            >
              {generatingPin ? 'Generating...' : '+ Generate Pin Draft'}
            </Button>
          </div>
        </div>

        {/* Filter pills */}
        <div className="px-5 py-3 border-b border-softborder flex flex-wrap gap-2">
          {[
            { id: 'all', label: 'All Pins' },
            { id: 'pending_approval', label: 'Pending Approval' },
            { id: 'scheduled', label: 'Approved / Scheduled' },
            { id: 'published', label: 'Published' },
            { id: 'failed', label: 'Failed' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setPinFilter(f.id as any)}
              className={`px-3 py-1 rounded-sm text-xs font-semibold ${
                pinFilter === f.id
                  ? 'bg-charcoal text-purewhite'
                  : 'bg-ivory-100 text-charcoal/80 hover:bg-ivory-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {filteredPins.length === 0 ? (
          <div className="p-10 text-center text-xs text-warmgrey">
            No Pin jobs in this view. Publishing a product or clicking &ldquo;Generate Pin Draft&rdquo; adds items here.
          </div>
        ) : (
          <div className="divide-y divide-softborder/70">
            {filteredPins.map((job) => (
              <div key={job.id} className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Pin Visual Preview */}
                <div className="lg:col-span-2">
                  <div className="relative aspect-[4/5] rounded-sm overflow-hidden border border-softborder bg-ivory-50 flex items-center justify-center">
                    {job.image_url ? (
                      <Image
                        src={job.image_url}
                        alt={job.pin_title}
                        fill
                        sizes="160px"
                        className="object-cover"
                      />
                    ) : (
                      <div className="text-center p-2 text-warmgrey">
                        <ImageOff className="w-6 h-6 mx-auto mb-1" />
                        <span className="text-[10px]">Missing Image</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Editable Pin Metadata */}
                <div className="lg:col-span-7 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        job.status === 'published'
                          ? 'bg-sage-100 text-sage-800'
                          : job.status === 'scheduled' || job.status === 'approved'
                          ? 'bg-ivory-200 text-charcoal'
                          : job.status === 'failed' || job.status === 'rejected'
                          ? 'bg-terracotta-100 text-terracotta'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {job.status.replace('_', ' ')}
                    </span>

                    {job.pinterest_pin_id && (
                      <span className="text-[11px] font-mono text-sage-800 bg-sage-50 px-2 py-0.5 rounded border border-sage-200">
                        Pin ID: {job.pinterest_pin_id}
                      </span>
                    )}

                    {job.scheduled_for && job.status !== 'published' && (
                      <span className="text-[11px] text-warmgrey">
                        Scheduled:{' '}
                        {new Date(job.scheduled_for).toLocaleString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                        })}{' '}
                        IST
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[10px] uppercase font-semibold text-warmgrey block mb-1">
                        Pin Title
                      </label>
                      <input
                        type="text"
                        maxLength={100}
                        disabled={job.status === 'published'}
                        value={job.pin_title}
                        onChange={(e) => updateJobLocal(job.id, { pin_title: e.target.value })}
                        className="w-full bg-ivory-50 border border-softborder p-2 rounded-sm text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-semibold text-warmgrey block mb-1">
                        Target Board
                      </label>
                      <select
                        disabled={job.status === 'published'}
                        value={job.board_id || ''}
                        onChange={(e) => updateJobLocal(job.id, { board_id: e.target.value })}
                        className="w-full bg-ivory-50 border border-softborder p-2 rounded-sm text-xs"
                      >
                        <option value="">Select Pinterest board...</option>
                        {boards.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase font-semibold text-warmgrey block mb-1">
                      Pin Description
                    </label>
                    <textarea
                      rows={2}
                      maxLength={500}
                      disabled={job.status === 'published'}
                      value={job.pin_description}
                      onChange={(e) => updateJobLocal(job.id, { pin_description: e.target.value })}
                      className="w-full bg-ivory-50 border border-softborder p-2 rounded-sm text-xs"
                    />
                  </div>

                  <p className="text-[11px] text-warmgrey truncate">
                    Destination URL:{' '}
                    <Link
                      href={`/product/${job.product_slug}`}
                      target="_blank"
                      className="text-terracotta hover:underline font-mono"
                    >
                      {job.destination_url}
                    </Link>
                  </p>

                  {job.last_error && (
                    <p className="text-[11px] text-terracotta flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>
                        {job.last_error} (Retries: {job.retry_count})
                      </span>
                    </p>
                  )}
                </div>

                {/* Actions */}
                <div className="lg:col-span-3 flex flex-wrap lg:flex-col gap-2">
                  {(job.status === 'pending_approval' || job.status === 'failed') && (
                    <button
                      type="button"
                      disabled={workingJobId === job.id || !job.image_url}
                      onClick={() => handlePinAction(job.id, 'approve', job)}
                      className="px-3 py-2 bg-sage text-purewhite rounded-sm text-xs font-semibold hover:bg-sage-600 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Approve & Schedule</span>
                    </button>
                  )}

                  {(job.status === 'scheduled' || job.status === 'approved') && (
                    <button
                      type="button"
                      disabled={workingJobId === job.id || settings.automation_paused}
                      onClick={() => handlePinAction(job.id, 'publish_now')}
                      className="px-3 py-2 bg-charcoal text-purewhite rounded-sm text-xs font-semibold hover:bg-charcoal-600 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Publish Now</span>
                    </button>
                  )}

                  {job.status === 'failed' && (
                    <button
                      type="button"
                      disabled={workingJobId === job.id || settings.automation_paused}
                      onClick={() => handlePinAction(job.id, 'retry')}
                      className="px-3 py-2 bg-ivory-100 border border-softborder text-charcoal rounded-sm text-xs font-semibold hover:bg-ivory-200 inline-flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry Publish</span>
                    </button>
                  )}

                  {job.status !== 'published' && job.status !== 'rejected' && (
                    <button
                      type="button"
                      disabled={workingJobId === job.id}
                      onClick={() => handlePinAction(job.id, 'reject')}
                      className="px-3 py-2 bg-terracotta-50 text-terracotta border border-terracotta-200 rounded-sm text-xs font-semibold hover:bg-terracotta-100 inline-flex items-center justify-center gap-1.5"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ===================================================================
          AUTOMATION LOGS & ERROR HISTORY
      =================================================================== */}
      <div className="bg-purewhite rounded-sm border border-softborder shadow-subtle overflow-hidden">
        <div className="p-5 border-b border-softborder flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-editorial text-xl font-medium text-charcoal">
              Automation Logs & Error History
            </h2>
            <p className="text-xs text-warmgrey mt-0.5">
              Audit trail of imports, enrichments, Pinterest OAuth refreshes, Pin publishing, retries, and n8n webhooks.
            </p>
          </div>
          <div className="flex gap-1.5">
            {(['all', 'error', 'warning', 'success'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLogFilter(lvl)}
                className={`px-2.5 py-1 rounded-sm text-[11px] font-semibold uppercase ${
                  logFilter === lvl
                    ? 'bg-charcoal text-purewhite'
                    : 'bg-ivory-100 text-charcoal/80 hover:bg-ivory-200'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-warmgrey">
            No automation events logged yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-ivory-50 border-b border-softborder text-warmgrey uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="py-3 px-4">Time (IST)</th>
                  <th className="py-3 px-4">Event</th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Message</th>
                  <th className="py-3 px-4 text-center">Retries</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-softborder/60">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-ivory-50/40">
                    <td className="py-2.5 px-4 text-warmgrey whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                      })}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-charcoal">
                      {log.event_type}
                    </td>
                    <td className="py-2.5 px-4 uppercase text-[10px] font-semibold text-warmgrey">
                      {log.source}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          log.status === 'success'
                            ? 'bg-sage-100 text-sage-800'
                            : log.status === 'error'
                            ? 'bg-terracotta-100 text-terracotta'
                            : log.status === 'warning'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-ivory-200 text-charcoal'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-charcoal/90">{log.message}</td>
                    <td className="py-2.5 px-4 text-center font-mono text-warmgrey">
                      {log.retry_count || 0}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
