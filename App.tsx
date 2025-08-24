
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { SpeechStatus } from './types';
import { PlayIcon, PauseIcon, LoadIcon, ResetIcon, FileUpIcon } from './components/icons';

declare const pdfjsLib: any;

const Button: React.FC<{ onClick: () => void; disabled?: boolean; children: React.ReactNode; className?: string; }> = ({ onClick, disabled, children, className = '' }) => (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center justify-center gap-2 px-4 py-2 font-semibold text-white rounded-lg shadow-md transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
    >
      {children}
    </button>
);

const App: React.FC = () => {
  const [text, setText] = useState<string>('');
  const [status, setStatus] = useState<SpeechStatus>('idle');
  const [isSupported, setIsSupported] = useState<boolean>(false);
  const [notification, setNotification] = useState<string | null>(null);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [isParsingPdf, setIsParsingPdf] = useState<boolean>(false);
  const [shouldLoadAfterParse, setShouldLoadAfterParse] = useState<boolean>(false);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const japaneseVoiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlighterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      setIsSupported(true);
      const synth = window.speechSynthesis;
      
      const setVoice = () => {
        const voices = synth.getVoices();
        const foundVoice = voices.find(voice => voice.lang === 'ja-JP');
        if (foundVoice) {
          japaneseVoiceRef.current = foundVoice;
        }
      };
      
      setVoice();
      if (synth.onvoiceschanged !== undefined) {
        synth.onvoiceschanged = setVoice;
      }

      // Cleanup on unmount
      return () => {
        synth.cancel();
      };
    }
  }, []);

  useEffect(() => {
      if (notification) {
          const timer = setTimeout(() => {
              setNotification(null);
          }, 3000);
          return () => clearTimeout(timer);
      }
  }, [notification]);
  
  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newText = e.target.value;
    setText(newText);
    if (status !== 'idle' || utteranceRef.current) {
        window.speechSynthesis.cancel();
        setStatus('idle');
        setHighlightIndex(0);
        utteranceRef.current = null;
    }
    if (textareaRef.current && highlighterRef.current) {
      textareaRef.current.scrollTop = 0;
      highlighterRef.current.scrollTop = 0;
    }
  };

  const handleLoad = useCallback(() => {
    if (!text.trim()) return;

    window.speechSynthesis.cancel();
    setHighlightIndex(0);
    if (textareaRef.current && highlighterRef.current) {
      textareaRef.current.scrollTop = 0;
      highlighterRef.current.scrollTop = 0;
    }

    const newUtterance = new SpeechSynthesisUtterance(text);
    if (japaneseVoiceRef.current) {
        newUtterance.voice = japaneseVoiceRef.current;
    }
    newUtterance.lang = 'ja-JP';
    newUtterance.rate = 1;
    newUtterance.pitch = 1;

    newUtterance.onboundary = (event) => {
        setHighlightIndex(event.charIndex);
        if (highlighterRef.current && textareaRef.current) {
            const container = highlighterRef.current;
            const totalScrollableHeight = container.scrollHeight - container.clientHeight;
            if (totalScrollableHeight > 0) {
              const scrollTarget = (event.charIndex / text.length) * totalScrollableHeight;
              highlighterRef.current.scrollTop = scrollTarget;
              textareaRef.current.scrollTop = scrollTarget;
            }
        }
    };
    newUtterance.onstart = () => setStatus('playing');
    newUtterance.onpause = () => setStatus('paused');
    newUtterance.onresume = () => setStatus('playing');
    newUtterance.onend = () => {
        setStatus('ready');
        setHighlightIndex(text.length); 
    };
    newUtterance.onerror = (e) => {
        console.error('Speech synthesis error:', e);
        setStatus('idle');
        setHighlightIndex(0);
    };

    utteranceRef.current = newUtterance;
    setStatus('ready');
    setNotification('音声データを読み込みました。');
  }, [text]);

  useEffect(() => {
    if (shouldLoadAfterParse && text.trim()) {
      handleLoad();
      setShouldLoadAfterParse(false);
      setNotification('PDFからテキストを抽出し、読み込みました。');
    }
  }, [shouldLoadAfterParse, text, handleLoad]);

  const handlePlayPause = () => {
    if (status === 'playing') {
      window.speechSynthesis.pause();
    } else if (status === 'paused') {
      window.speechSynthesis.resume();
    } else if (status === 'ready' && utteranceRef.current) {
      if (highlightIndex >= text.length) {
        setHighlightIndex(0);
        handleLoad(); 
        setTimeout(() => {
          if (utteranceRef.current) {
            window.speechSynthesis.speak(utteranceRef.current);
          }
        }, 100);
      } else {
        window.speechSynthesis.speak(utteranceRef.current);
      }
    }
  };

  const handleReset = () => {
    window.speechSynthesis.cancel();
    setText('');
    utteranceRef.current = null;
    setStatus('idle');
    setHighlightIndex(0);
    if (textareaRef.current && highlighterRef.current) {
      textareaRef.current.scrollTop = 0;
      highlighterRef.current.scrollTop = 0;
    }
  };

  const handlePdfUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.type !== 'application/pdf') {
        setNotification('PDFファイルを選択してください。');
        if(e.target) e.target.value = '';
        return;
    }

    setIsParsingPdf(true);
    setNotification('PDFを処理中...');
    handleReset(); 

    try {
        const fileReader = new FileReader();
        fileReader.onload = async () => {
            try {
                const typedArray = new Uint8Array(fileReader.result as ArrayBuffer);
                const pdf = await pdfjsLib.getDocument(typedArray).promise;
                const numPages = pdf.numPages;
                let fullText = '';

                for (let i = 1; i <= numPages; i++) {
                    const page = await pdf.getPage(i);
                    const textContent = await page.getTextContent();
                    const pageText = textContent.items.map((s: any) => s.str).join(' ');
                    fullText += pageText + '\n';
                }
                
                const trimmedText = fullText.trim();
                setText(trimmedText);

                if (trimmedText) {
                    setShouldLoadAfterParse(true);
                } else {
                    setNotification('PDFからテキストを抽出しましたが、内容が空でした。');
                }
            } catch (error) {
                console.error('Error parsing PDF:', error);
                setNotification('PDFの解析に失敗しました。');
                setText('');
            } finally {
                setIsParsingPdf(false);
                if(e.target) e.target.value = '';
            }
        };
        fileReader.onerror = () => {
            console.error('Error reading file');
            setNotification('ファイルの読み込みに失敗しました。');
            setIsParsingPdf(false);
            if(e.target) e.target.value = '';
        };
        fileReader.readAsArrayBuffer(file);
    } catch (error) {
        console.error('Error setting up file reader:', error);
        setNotification('エラーが発生しました。');
        setIsParsingPdf(false);
        if(e.target) e.target.value = '';
    }
  };
  

  if (!isSupported) {
    return (
      <div className="flex items-center justify-center min-h-screen text-amber-900">
        <div className="p-8 bg-white rounded-lg shadow-xl">
          <h2 className="text-xl font-bold text-red-500">エラー</h2>
          <p className="mt-2 text-amber-800">お使いのブラウザは音声合成に対応していません。</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen text-amber-900 flex flex-col items-center justify-center p-4">
        <style>{`
            .hide-scrollbar::-webkit-scrollbar {
                display: none;
            }
            .hide-scrollbar {
                -ms-overflow-style: none;
                scrollbar-width: none;
            }
        `}</style>
        <div className="w-full max-w-2xl mx-auto">
            <header className="text-center mb-8">
                <h1 className="inline-block border-2 border-amber-400 rounded-lg px-6 py-3 text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-orange-400 to-rose-400">
                テキスト読み上げ
                </h1>
                <p className="text-amber-600 mt-4">入力した日本語の文章を滑らかに読み上げます。</p>
            </header>

            <main className="bg-white/80 backdrop-blur-sm border border-amber-200/80 rounded-2xl shadow-xl p-6">
                <div className="relative">
                     <div 
                        ref={highlighterRef}
                        aria-hidden="true"
                        className="w-full h-96 p-4 rounded-lg text-lg leading-relaxed absolute top-0 left-0 pointer-events-none text-amber-800 overflow-y-auto"
                        style={{ whiteSpace: 'pre-wrap' }}
                      >
                        <span style={{ backgroundColor: '#ffffdb', color: '#6b463c' }}>{text.substring(0, highlightIndex)}</span>
                        <span>{text.substring(highlightIndex)}</span>
                     </div>
                    <textarea
                    ref={textareaRef}
                    value={text}
                    onChange={handleTextChange}
                    onScroll={(e) => {
                        if (highlighterRef.current) {
                          highlighterRef.current.scrollTop = e.currentTarget.scrollTop;
                        }
                    }}
                    placeholder="ここに読み上げたい日本語の文章を入力するか、PDFをアップロードしてください..."
                    className="w-full h-96 p-4 bg-transparent border-2 border-amber-300 rounded-lg focus:ring-2 focus:ring-orange-400 focus:border-orange-400 transition duration-300 resize-none text-lg leading-relaxed placeholder-amber-400 text-amber-800 hide-scrollbar"
                    style={{ color: 'transparent', caretColor: '#b45309' }}
                    spellCheck="false"
                    />
                    <div className="absolute bottom-3 right-3 text-xs text-amber-500">
                        {text.length} 文字
                    </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-4 mt-6">
                    <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileChange}
                        accept=".pdf"
                        className="hidden"
                    />
                    <Button
                        onClick={handlePdfUploadClick}
                        disabled={isParsingPdf || status === 'playing'}
                        className="bg-indigo-500 hover:bg-indigo-600 focus:ring-indigo-500"
                    >
                        <FileUpIcon className="w-5 h-5" />
                        {isParsingPdf ? '処理中...' : 'PDFアップロード'}
                    </Button>
                    <Button
                        onClick={handleLoad}
                        disabled={!text.trim() || status === 'playing' || isParsingPdf}
                        className="bg-orange-500 hover:bg-orange-600 focus:ring-orange-500"
                    >
                        <LoadIcon className="w-5 h-5" />
                        読み込み
                    </Button>
                    <Button
                        onClick={handlePlayPause}
                        disabled={(status !== 'ready' && status !== 'playing' && status !== 'paused') || isParsingPdf}
                        className={status === 'playing' 
                            ? "bg-amber-500 hover:bg-amber-600 focus:ring-amber-500" 
                            : "bg-teal-500 hover:bg-teal-600 focus:ring-teal-500"}
                    >
                        {status === 'playing' ? <PauseIcon className="w-5 h-5" /> : <PlayIcon className="w-5 h-5" />}
                        {status === 'playing' ? '停止' : '再生'}
                    </Button>
                    <Button
                        onClick={handleReset}
                        disabled={(!text.trim() && status === 'idle') || isParsingPdf}
                        className="bg-rose-500 hover:bg-rose-600 focus:ring-rose-500"
                    >
                        <ResetIcon className="w-5 h-5" />
                        リセット
                    </Button>
                </div>
                 <div className="h-6 mt-4 text-center">
                    {notification && (
                        <p className="text-teal-700 font-medium transition-opacity duration-300 opacity-100">
                            {notification}
                        </p>
                    )}
                </div>
            </main>
             <footer className="text-center mt-8 text-amber-600 text-sm">
                <p>Web Speech API を利用しています。</p>
            </footer>
        </div>
    </div>
  );
};

export default App;
