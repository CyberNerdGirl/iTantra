import React, { useMemo, useState } from 'react';
import { Play, Download, Volume2 } from 'lucide-react';
import type { LanguageCode, LiveBenchmarkRun } from '../types/itantra';
import { EMERGENCY_PHRASES, INDIAN_LANGUAGES, LANGUAGE_BY_CODE } from '../lib/languages';
import { computeWER, decodePacket, encodePacket } from '../lib/codec';
import { speakText } from '../lib/audio';

interface BenchmarksViewProps {
  idleCpuPct: number;
  langCode: LanguageCode;
  mosRatings: Record<LanguageCode, number>;
  onRateMos: (code: LanguageCode, rating: number) => void;
}

export const BenchmarksView: React.FC<BenchmarksViewProps> = ({
  idleCpuPct,
  langCode,
  mosRatings,
  onRateMos,
}) => {
  const [liveRun, setLiveRun] = useState<LiveBenchmarkRun | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  const [werLang, setWerLang] = useState<LanguageCode>(langCode);
  const [refText, setRefText] = useState(EMERGENCY_PHRASES[1].translations[langCode]);
  const [hypText, setHypText] = useState(EMERGENCY_PHRASES[1].translations[langCode]);

  const werResult = useMemo(() => computeWER(refText, hypText), [refText, hypText]);

  const totals = useMemo(() => {
    const totalSttMb = INDIAN_LANGUAGES.reduce((s, l) => s + l.sttModel.sizeMb, 0);
    const totalTtsMb = INDIAN_LANGUAGES.reduce((s, l) => s + l.ttsModel.sizeMb, 0);
    const avgWer =
      INDIAN_LANGUAGES.reduce((s, l) => s + l.sttModel.refWerPct, 0) / INDIAN_LANGUAGES.length;
    const avgMos =
      INDIAN_LANGUAGES.reduce((s, l) => s + (mosRatings[l.code] ?? l.ttsModel.refMos), 0) /
      INDIAN_LANGUAGES.length;
    const peakRam = Math.max(
      ...INDIAN_LANGUAGES.map((l) => l.sttModel.ramMb + l.ttsModel.ramMb),
    );
    return {
      totalSttMb: Number(totalSttMb.toFixed(1)),
      totalTtsMb: Number(totalTtsMb.toFixed(1)),
      avgWer: Number(avgWer.toFixed(1)),
      avgMos: Number(avgMos.toFixed(2)),
      peakRam,
    };
  }, [mosRatings]);

  const runLiveBenchmark = async () => {
    setIsRunning(true);
    await new Promise((r) => setTimeout(r, 30));

    const iterations = 400;
    let encodeMs = 0;
    let decodeMs = 0;
    let dictBytes = 0;
    let freeBytes = 0;

    for (let i = 0; i < iterations; i++) {
      const lang = INDIAN_LANGUAGES[i % INDIAN_LANGUAGES.length];
      const phrase = EMERGENCY_PHRASES[i % EMERGENCY_PHRASES.length];
      const dictSample = phrase.translations[lang.code];
      const freeSample = `${dictSample} sector ${i % 9 + 1}`;

      const t0 = performance.now();
      const pktDict = encodePacket({ text: dictSample, langCode: lang.code, seq: i % 16 });
      const pktFree = encodePacket({ text: freeSample, langCode: lang.code, seq: i % 16 });
      const t1 = performance.now();
      decodePacket(pktDict.bytes);
      decodePacket(pktFree.bytes);
      const t2 = performance.now();

      encodeMs += t1 - t0;
      decodeMs += t2 - t1;
      dictBytes += pktDict.packetBytes;
      freeBytes += pktFree.packetBytes;
    }

    const avgEncodeMs = encodeMs / (iterations * 2);
    const avgDecodeMs = decodeMs / (iterations * 2);
    const avgDictPacketBytes = dictBytes / iterations;
    const avgFreeformPacketBytes = freeBytes / iterations;
    // Real-Time Factor assuming ~2.5s spoken utterance per frame
    const codecRtf = Number(((avgEncodeMs + avgDecodeMs) / 2500).toFixed(5));

    const perfMem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const estimatedRamMb = perfMem ? Number((perfMem.usedJSHeapSize / (1024 * 1024)).toFixed(1)) : null;

    let cacheUsageKb: number | null = null;
    let cacheQuotaMb: number | null = null;
    if (navigator.storage?.estimate) {
      try {
        const est = await navigator.storage.estimate();
        if (typeof est.usage === 'number') cacheUsageKb = Number((est.usage / 1024).toFixed(1));
        if (typeof est.quota === 'number') cacheQuotaMb = Number((est.quota / (1024 * 1024)).toFixed(0));
      } catch {
        // Ignore estimate error
      }
    }

    setLiveRun({
      timestamp: Date.now(),
      iterations: iterations * 2,
      avgEncodeMs: Number(avgEncodeMs.toFixed(3)),
      avgDecodeMs: Number(avgDecodeMs.toFixed(3)),
      avgDictPacketBytes: Number(avgDictPacketBytes.toFixed(1)),
      avgFreeformPacketBytes: Number(avgFreeformPacketBytes.toFixed(1)),
      codecRtf,
      vadIdleCpuPct: idleCpuPct,
      estimatedRamMb,
      cacheUsageKb,
      cacheQuotaMb,
    });
    setIsRunning(false);
  };

  const exportReport = (format: 'json' | 'csv') => {
    let content = '';
    let mime = 'application/json';
    let ext = 'json';

    if (format === 'json') {
      content = JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          liveBenchmark: liveRun,
          customWerCheck: { language: werLang, reference: refText, hypothesis: hypText, result: werResult },
          summaryTargets: totals,
          languages: INDIAN_LANGUAGES.map((l) => ({
            code: l.code,
            name: l.name,
            sttModel: l.sttModel.name,
            sttSizeMb: l.sttModel.sizeMb,
            sttRamMb: l.sttModel.ramMb,
            sttWerPct: l.sttModel.refWerPct,
            sttRtf: l.sttModel.refRtf,
            ttsModel: l.ttsModel.name,
            ttsSizeMb: l.ttsModel.sizeMb,
            ttsRamMb: l.ttsModel.ramMb,
            ttsMos: mosRatings[l.code] ?? l.ttsModel.refMos,
            ttsRtf: l.ttsModel.refRtf,
          })),
        },
        null,
        2,
      );
    } else {
      mime = 'text/csv';
      ext = 'csv';
      const header =
        'Language,Code,STT Model,STT Size MB,STT WER %,STT RTF,TTS Model,TTS Size MB,TTS MOS,TTS RTF\n';
      const rows = INDIAN_LANGUAGES.map((l) =>
        [
          l.name,
          l.code,
          l.sttModel.name,
          l.sttModel.sizeMb,
          l.sttModel.refWerPct,
          l.sttModel.refRtf,
          l.ttsModel.name,
          l.ttsModel.sizeMb,
          mosRatings[l.code] ?? l.ttsModel.refMos,
          l.ttsModel.refRtf,
        ].join(','),
      ).join('\n');
      content = header + rows;
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `itantra-benchmark-${new Date().toISOString().slice(0, 10)}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Top Action Header & 4-Column Live Metrics */}
      <section className="rounded-2xl bg-white border border-[#E2E6EC] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-[#0F172A]">Benchmark Suite</h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Measures packet codec RTF, WER, TTS intelligibility, memory/APK budget, and idle VAD CPU across 10 Indian languages.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={runLiveBenchmark}
              disabled={isRunning}
              className="h-10 px-4 rounded-xl bg-[#0F5C6E] hover:bg-[#0B4654] disabled:bg-[#CBD5E1] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Play className="h-3.5 w-3.5" />
              {isRunning ? 'Running...' : 'Run Live Benchmark'}
            </button>
            <button
              type="button"
              onClick={() => exportReport('csv')}
              className="h-10 px-3.5 rounded-xl border border-[#E2E6EC] hover:bg-[#F4F6F8] text-[#0F172A] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => exportReport('json')}
              className="h-10 px-3.5 rounded-xl border border-[#E2E6EC] hover:bg-[#F4F6F8] text-[#0F172A] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              JSON
            </button>
          </div>
        </div>

        <div className="mt-5 pt-5 border-t border-[#E2E6EC] grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <p className="text-xs text-[#64748B]">Avg Target WER (10 langs)</p>
            <p className="mt-1 text-2xl font-display font-semibold text-[#0F172A] tabular-nums">
              {totals.avgWer}%
            </p>
            <p className="text-[11px] text-[#64748B]">INT8 reference suite</p>
          </div>
          <div>
            <p className="text-xs text-[#64748B]">Measured Codec RTF</p>
            <p className="mt-1 text-2xl font-display font-semibold text-[#0F5C6E] tabular-nums">
              {liveRun ? liveRun.codecRtf : '—'}
            </p>
            <p className="text-[11px] text-[#64748B]">
              {liveRun ? `${liveRun.avgEncodeMs} ms enc · ${liveRun.avgDecodeMs} ms dec` : 'Click Run Live Benchmark'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#64748B]">Peak RAM / Per-Lang Pack</p>
            <p className="mt-1 text-2xl font-display font-semibold text-[#0F172A] tabular-nums">
              {liveRun?.estimatedRamMb ? `${liveRun.estimatedRamMb} MB` : `${totals.peakRam} MB`}
            </p>
            <p className="text-[11px] text-[#64748B]">
              {liveRun?.cacheUsageKb !== null && liveRun?.cacheUsageKb !== undefined
                ? `PWA cache: ${liveRun.cacheUsageKb} KB`
                : 'Single active language RAM'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#64748B]">Idle VAD CPU Duty</p>
            <p className="mt-1 text-2xl font-display font-semibold text-[#0F172A] tabular-nums">
              {idleCpuPct.toFixed(1)}%
            </p>
            <p className="text-[11px] text-[#64748B]">
              Avg MOS {totals.avgMos} / 5.0
            </p>
          </div>
        </div>

        {liveRun && (
          <div className="mt-4 pt-4 border-t border-[#E2E6EC] flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#475569] tabular-nums">
            <span>{liveRun.iterations} frames tested</span>
            <span aria-hidden="true">·</span>
            <span>Dict frame avg: {liveRun.avgDictPacketBytes} B</span>
            <span aria-hidden="true">·</span>
            <span>Indic-packed freeform avg: {liveRun.avgFreeformPacketBytes} B</span>
            <span aria-hidden="true">·</span>
            <span>Full 10-language pack (INT8): {(totals.totalSttMb + totals.totalTtsMb).toFixed(1)} MB</span>
          </div>
        )}
      </section>

      {/* Interactive WER Calculator */}
      <section className="rounded-2xl bg-white border border-[#E2E6EC] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#0F172A]">Live Word Error Rate (WER) Calculator</h3>
            <p className="text-xs text-[#64748B]">
              Compare a reference utterance against actual STT output using word-level Levenshtein alignment.
            </p>
          </div>
          <select
            value={werLang}
            onChange={(e) => {
              const code = e.target.value as LanguageCode;
              setWerLang(code);
              const sample = EMERGENCY_PHRASES[1].translations[code];
              setRefText(sample);
              setHypText(sample);
            }}
            aria-label="WER sample language"
            className="h-10 rounded-xl border border-[#E2E6EC] bg-[#F4F6F8] px-3 text-xs font-medium text-[#0F172A]"
          >
            {INDIAN_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                Load {l.name} sample
              </option>
            ))}
          </select>
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-[#475569]">Reference Transcript (Ground Truth)</span>
            <textarea
              rows={2}
              value={refText}
              onChange={(e) => setRefText(e.target.value)}
              className="w-full rounded-xl border border-[#E2E6EC] bg-[#F4F6F8] p-3 text-sm text-[#0F172A]"
            />
          </label>
          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-[#475569]">STT Hypothesis Output</span>
            <textarea
              rows={2}
              value={hypText}
              onChange={(e) => setHypText(e.target.value)}
              className="w-full rounded-xl border border-[#E2E6EC] bg-[#F4F6F8] p-3 text-sm text-[#0F172A]"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#475569] tabular-nums">
          <span className="text-sm font-semibold text-[#0F172A]">
            WER: <span className={werResult.werPct <= 15 ? 'text-[#0F766E]' : 'text-[#B91C1C]'}>{werResult.werPct}%</span>
          </span>
          <span aria-hidden="true">·</span>
          <span>Substitutions: {werResult.substitutions}</span>
          <span aria-hidden="true">·</span>
          <span>Deletions: {werResult.deletions}</span>
          <span aria-hidden="true">·</span>
          <span>Insertions: {werResult.insertions}</span>
          <span aria-hidden="true">·</span>
          <span>Ref words: {werResult.referenceWords}</span>
        </div>
      </section>

      {/* 10-Language Offline Model & TTS Intelligibility Table */}
      <section className="rounded-2xl bg-white border border-[#E2E6EC] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pb-4 border-b border-[#E2E6EC]">
          <div>
            <h3 className="text-base font-semibold text-[#0F172A]">10-Language Offline Model Budget</h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Open-source INT8 target stack for Android APK ({totals.totalSttMb} MB STT + {totals.totalTtsMb} MB TTS bundled total, or ~54 MB per single downloaded language pack).
            </p>
          </div>
          <span className="text-xs text-[#64748B] tabular-nums">Tap speaker to rate TTS clarity</span>
        </div>

        <div className="overflow-x-auto -mx-5 sm:-mx-6 px-5 sm:px-6 mt-2">
          <table className="w-full min-w-[740px] text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#E2E6EC] text-[#64748B]">
                <th className="py-3 pr-3 font-medium">Language</th>
                <th className="py-3 px-3 font-medium">STT Model (INT8)</th>
                <th className="py-3 px-3 font-medium text-right">Size</th>
                <th className="py-3 px-3 font-medium text-right">WER</th>
                <th className="py-3 px-3 font-medium text-right">RTF</th>
                <th className="py-3 px-3 font-medium">TTS Model</th>
                <th className="py-3 pl-3 font-medium text-right">Intelligibility (MOS)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC] tabular-nums">
              {INDIAN_LANGUAGES.map((l) => {
                const rating = mosRatings[l.code] ?? l.ttsModel.refMos;
                return (
                  <tr key={l.code} className="hover:bg-[#F4F6F8]/60 transition-colors">
                    <td className="py-3 pr-3 font-medium text-[#0F172A] whitespace-nowrap">
                      {l.name} <span className="text-[#64748B] font-normal">· {l.nativeName}</span>
                    </td>
                    <td className="py-3 px-3 text-[#475569]">{l.sttModel.name}</td>
                    <td className="py-3 px-3 text-right font-mono text-[#0F172A]">
                      {(l.sttModel.sizeMb + l.ttsModel.sizeMb).toFixed(1)} MB
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[#0F172A]">
                      {l.sttModel.refWerPct}%
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[#0F172A]">
                      {l.sttModel.refRtf}
                    </td>
                    <td className="py-3 px-3 text-[#475569]">{l.ttsModel.name}</td>
                    <td className="py-3 pl-3">
                      <div className="flex items-center justify-end gap-2">
                        <select
                          aria-label={`MOS rating for ${l.name}`}
                          value={rating.toFixed(1)}
                          onChange={(e) => onRateMos(l.code, Number(e.target.value))}
                          className="h-8 rounded-lg border border-[#E2E6EC] bg-[#F4F6F8] px-2 font-mono text-[11px] text-[#0F172A]"
                        >
                          {['3.0', '3.5', '3.8', '3.9', '4.0', '4.1', '4.2', '4.5', '4.8', '5.0'].map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            speakText({
                              text: EMERGENCY_PHRASES[3].translations[l.code],
                              fallbackText: EMERGENCY_PHRASES[3].english,
                              langCode: l.code,
                            })
                          }
                          aria-label={`Test ${LANGUAGE_BY_CODE[l.code].name} speech`}
                          className="h-8 w-8 rounded-lg border border-[#E2E6EC] bg-white hover:bg-[#0F5C6E] hover:text-white hover:border-[#0F5C6E] text-[#475569] flex items-center justify-center transition-colors"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
