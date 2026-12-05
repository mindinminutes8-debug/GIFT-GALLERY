import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Camera,
  Loader2,
  Send,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CATEGORIES } from '../data/storeConfig';
import { GEMINI_VOICES, GeminiVoiceName, stopSpeaking, synthesizeAndPlaySpeech } from '../lib/tts';

interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  modelUsed?: string;
}

interface ImageAnalysisResult {
  aestheticSummary: string;
  occasionFit: string;
  wrappingRecommendation: string;
  recommendedCategorySlugs: string[];
  giftNoteSuggestion: string;
  detailedGuidance: string;
}

const CHAT_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Fast Default)' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite (Low Latency)' },
  { id: 'gemini-4-argon', label: 'Gemini 4 Argon (Pro)' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Deep)' },
];

export const GiftStudioPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'concierge' | 'vision'>('concierge');

  // Multi-turn Chatbot state
  const [selectedModel, setSelectedModel] = useState('gemini-4-hydrogen');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'model',
      text: 'Namaste and welcome to Gift Gallery! Tell me who you are celebrating, the occasion, and your budget in ₹ — I will curate ideal gifts and craft a custom greeting card note for you.',
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement>(null);

  // Image Analysis state (gemini-4-argon)
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState('image/jpeg');
  const [imagePrompt, setImagePrompt] = useState(
    'Analyze this inspiration photo or gift item. Identify the style aesthetic, best occasion & recipient, ideal wrapping presentation, matching Gift Gallery categories, and a 2-sentence gift card message.'
  );
  const [analyzing, setAnalyzing] = useState(false);
  const [visionError, setVisionError] = useState<string | null>(null);
  const [visionResult, setVisionResult] = useState<ImageAnalysisResult | null>(null);
  const [visionModelUsed, setVisionModelUsed] = useState<string | null>(null);

  // TTS state (gemini-3.8-flash-tts)
  const [voice, setVoice] = useState<GeminiVoiceName>('Kore');
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, chatLoading]);

  useEffect(() => {
    return () => stopSpeaking();
  }, []);

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || chatLoading) return;

    const nextMessages: ChatMessage[] = [...messages, { role: 'user', text: trimmed }];
    setMessages(nextMessages);
    setChatInput('');
    setChatLoading(true);
    setChatError(null);

    try {
      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: selectedModel,
          messages: nextMessages.map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not reach concierge.');

      setMessages((prev) => [
        ...prev,
        { role: 'model', text: data.text, modelUsed: data.modelUsed },
      ]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Concierge error');
    } finally {
      setChatLoading(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageMimeType(file.type || 'image/jpeg');
    setVisionResult(null);
    setVisionError(null);

    const reader = new FileReader();
    reader.onload = () => setImagePreview(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleAnalyzeImage = async () => {
    if (!imagePreview || analyzing) return;
    setAnalyzing(true);
    setVisionError(null);

    try {
      const res = await fetch('/api/gemini/analyze-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: imagePreview,
          mimeType: imageMimeType,
          focusNote: imagePrompt.slice(0, 200),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Image analysis failed.');
      setVisionResult(data.analysis);
      setVisionModelUsed(data.modelUsed);
    } catch (err) {
      setVisionError(err instanceof Error ? err.message : 'Failed to analyze image.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSpeak = async (key: string, text: string) => {
    if (speakingKey === key) {
      stopSpeaking();
      setSpeakingKey(null);
      return;
    }
    setSpeakingKey(key);
    try {
      const { audio } = await synthesizeAndPlaySpeech({ text, voiceName: voice });
      audio.onended = () => setSpeakingKey(null);
      audio.onerror = () => setSpeakingKey(null);
    } catch (err) {
      setSpeakingKey(null);
      const message = err instanceof Error ? err.message : 'Voice preview unavailable right now.';
      if (activeTab === 'concierge') {
        setChatError(message);
      } else {
        setVisionError(message);
      }
    }
  };

  return (
    <div className="min-h-screen bg-cream pb-20">
      <div className="bg-burgundy text-white py-10 sm:py-14 px-4 sm:px-6 lg:px-8">
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-gold text-xs font-bold uppercase tracking-widest">
              <Sparkles className="w-3.5 h-3.5" />
              Gift Gallery Studio
            </div>
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-serif font-black text-white uppercase tracking-tight">
              AI Gift Concierge
            </h1>
            <p className="text-white/80 text-xs sm:text-sm max-w-xl">
              Chat with our multi-turn gifting stylist, upload an inspiration photo for curated
              pairings, and listen to personalized gift notes read aloud.
            </p>
          </div>

          <div className="flex bg-white/10 p-1 rounded-2xl border border-white/15 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('concierge')}
              className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                activeTab === 'concierge'
                  ? 'bg-gold text-burgundy shadow'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Concierge Chat
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('vision')}
              className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                activeTab === 'vision'
                  ? 'bg-gold text-burgundy shadow'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              Visual Match
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-3 sm:px-6 lg:px-8 -mt-6 space-y-6">
        <div className="bg-white rounded-2xl border border-gold-light p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-bold text-burgundy">
            <Volume2 className="w-4 h-4 text-gold" />
            <span>Voice Reader (gemini-3.8-flash-tts):</span>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={voice}
              onChange={(e) => setVoice(e.target.value as GeminiVoiceName)}
              className="h-9 px-3 rounded-xl bg-cream-dark border border-gold-light text-xs font-bold text-burgundy outline-none"
            >
              {GEMINI_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {activeTab === 'concierge' ? (
          <div className="bg-white rounded-3xl border border-gold-light shadow-xl shadow-burgundy/5 overflow-hidden">
            <div className="p-4 sm:p-6 border-b border-gold-light bg-cream-dark/60 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-burgundy">
                  Model:
                </span>
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="h-9 px-3 rounded-xl bg-white border border-gold-light text-xs font-bold text-burgundy outline-none"
                >
                  {CHAT_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <span className="text-[11px] font-semibold text-stone-500">
                Curating gifts in Marol, Mumbai • INR (₹)
              </span>
            </div>

            <div className="h-[440px] overflow-y-auto p-4 sm:p-6 space-y-4 no-scrollbar bg-cream/30">
              {messages.map((msg, idx) => {
                const key = `msg-${idx}`;
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={key}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed space-y-2 ${
                        isUser
                          ? 'bg-burgundy text-white rounded-br-sm'
                          : 'bg-white border border-gold-light text-stone-800 rounded-bl-sm shadow-xs'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{msg.text}</p>
                      {!isUser && (
                        <div className="flex items-center justify-between gap-3 pt-1 border-t border-gold-light/40">
                          <span className="text-[10px] font-mono text-stone-400">
                            {msg.modelUsed || selectedModel}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleSpeak(key, msg.text)}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-burgundy hover:text-gold transition-colors"
                          >
                            {speakingKey === key ? (
                              <>
                                <VolumeX className="w-3.5 h-3.5" /> Stop
                              </>
                            ) : (
                              <>
                                <Volume2 className="w-3.5 h-3.5" /> Speak Reply
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {chatLoading && (
                <div className="flex justify-start">
                  <div className="bg-white border border-gold-light rounded-2xl px-4 py-3 text-xs font-bold text-burgundy flex items-center gap-2 shadow-xs">
                    <Loader2 className="w-4 h-4 animate-spin text-gold" />
                    Curating gift suggestions...
                  </div>
                </div>
              )}

              {chatError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
                  {chatError}
                </div>
              )}
              <div ref={threadEndRef} />
            </div>

            <div className="p-4 sm:p-5 border-t border-gold-light bg-white space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Anniversary gift for wife under ₹2,000',
                  'Diwali corporate hamper ideas for 20 clients',
                  'Write a warm birthday wish for my sister',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => setChatInput(prompt)}
                    className="px-3 py-1 rounded-full bg-cream-dark border border-gold-light text-[11px] font-semibold text-burgundy hover:bg-gold/20 transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
              <form onSubmit={handleSendMessage} className="flex gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Describe the recipient, occasion, or budget in ₹..."
                  className="input-field flex-1"
                />
                <button
                  type="submit"
                  disabled={chatLoading || !chatInput.trim()}
                  className="btn-primary px-6 shrink-0 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-3xl border border-gold-light p-5 sm:p-8 shadow-xl shadow-burgundy/5 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-5 space-y-4">
              <h2 className="text-xl font-serif font-bold text-burgundy">
                Upload Gift Inspiration Photo
              </h2>
              <p className="text-xs text-stone-600 leading-relaxed">
                Upload a photo of room decor, an outfit, or an example keepsake. Powered by{' '}
                <span className="font-mono font-bold text-burgundy">gemini-4-argon</span> to match
                aesthetics, wrapping, and Gift Gallery categories.
              </p>

              <label className="block border-2 border-dashed border-gold-light hover:border-burgundy rounded-2xl p-5 text-center cursor-pointer bg-cream-dark/50 transition-all">
                {imagePreview ? (
                  <img
                    src={imagePreview}
                    alt="Uploaded inspiration"
                    className="w-full h-56 object-cover rounded-xl mb-3"
                  />
                ) : (
                  <div className="py-10 space-y-2">
                    <Upload className="w-8 h-8 text-gold mx-auto" />
                    <p className="text-xs font-bold text-burgundy">
                      Click to upload JPEG, PNG, or WebP
                    </p>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileSelect}
                  className="hidden"
                />
              </label>

              <div className="space-y-1.5">
                <label className="text-[11px] font-black uppercase tracking-wider text-stone-500">
                  Analysis Prompt
                </label>
                <textarea
                  rows={3}
                  value={imagePrompt}
                  onChange={(e) => setImagePrompt(e.target.value)}
                  className="w-full rounded-xl border border-gold-light bg-cream-dark p-3 text-xs text-stone-800 outline-none focus:ring-2 focus:ring-burgundy"
                />
              </div>

              <button
                type="button"
                disabled={!imagePreview || analyzing}
                onClick={handleAnalyzeImage}
                className="btn-primary w-full disabled:opacity-50"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Analyzing Photo...
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" /> Analyze Image
                  </>
                )}
              </button>

              {visionError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
                  {visionError}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 space-y-5">
              {visionResult ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-serif font-bold text-burgundy">
                      Curator Analysis
                    </h3>
                    {visionModelUsed && (
                      <span className="text-[10px] font-mono bg-cream-dark px-2.5 py-1 rounded-full border border-gold-light text-stone-500">
                        {visionModelUsed}
                      </span>
                    )}
                  </div>

                  <div className="p-4 rounded-2xl bg-cream-dark border border-gold-light space-y-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-gold">
                      Visual Aesthetic
                    </span>
                    <p className="text-sm text-stone-800 leading-relaxed">
                      {visionResult.aestheticSummary}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="p-4 rounded-2xl bg-cream border border-gold-light space-y-1">
                      <span className="text-[10px] font-black uppercase tracking-wider text-gold">
                        Occasion &amp; Recipient
                      </span>
                      <p className="text-xs text-stone-700 leading-relaxed">
                        {visionResult.occasionFit}
                      </p>
                    </div>
                    <div className="p-4 rounded-2xl bg-cream border border-gold-light space-y-1">
                      <span className="text-[10px] font-black uppercase tracking-wider text-gold">
                        Wrapping Pairing
                      </span>
                      <p className="text-xs text-stone-700 leading-relaxed">
                        {visionResult.wrappingRecommendation}
                      </p>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-burgundy text-white space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-gold">
                        Suggested Greeting Card Note
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleSpeak('vision-note', visionResult.giftNoteSuggestion)
                        }
                        className="inline-flex items-center gap-1 text-xs font-bold text-gold hover:text-white"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        {speakingKey === 'vision-note' ? 'Stop' : 'Listen'}
                      </button>
                    </div>
                    <p className="text-sm italic font-serif leading-relaxed">
                      &ldquo;{visionResult.giftNoteSuggestion}&rdquo;
                    </p>
                  </div>

                  <div className="space-y-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-burgundy block">
                      Recommended Collections
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {visionResult.recommendedCategorySlugs.map((slug) => {
                        const cat = CATEGORIES.find((c) => c.slug === slug);
                        return (
                          <Link
                            key={slug}
                            to={`/category/${cat ? cat.slug : 'hampers'}`}
                            className="px-4 py-2 rounded-xl bg-cream-dark border border-gold-light text-xs font-bold text-burgundy hover:bg-gold hover:text-burgundy transition-all"
                          >
                            {cat ? cat.name : slug} →
                          </Link>
                        );
                      })}
                    </div>
                  </div>

                  <p className="text-xs text-stone-600 leading-relaxed">
                    {visionResult.detailedGuidance}
                  </p>
                </div>
              ) : (
                <div className="h-full min-h-[300px] rounded-2xl bg-cream-dark/40 border border-gold-light/60 flex flex-col items-center justify-center text-center p-8 space-y-3">
                  <Camera className="w-10 h-10 text-gold" />
                  <h3 className="font-serif font-bold text-lg text-burgundy">
                    Ready for Visual Curation
                  </h3>
                  <p className="text-xs text-stone-500 max-w-sm">
                    Select an image on the left and click Analyze Image to get wrapping advice,
                    category matches, and a spoken gift card note.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
