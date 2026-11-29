import { useEffect, useRef, useState } from 'react';
import { ScanLine, X } from 'lucide-react';

// Tarayıcının yerleşik BarcodeDetector API'si (Android Chrome, masaüstü Chrome/Edge). iOS Safari'de yoksa düğme gizlenir.
interface DetectedCode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedCode[]>;
}
type DetectorCtor = new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
const Detector = (globalThis as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;

export const scannerSupported = () => !!Detector && !!navigator.mediaDevices?.getUserMedia;

/** Seri numarası alanının yanına konan "kamerayla oku" düğmesi */
export default function SerialScanButton({ onResult }: { onResult: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  if (!scannerSupported()) return null;
  return (
    <>
      <button type="button" className="btn-icon border border-line shrink-0" onClick={() => setOpen(true)} aria-label="Barkod / QR okut" title="Barkod / QR okut">
        <ScanLine className="w-5 h-5" />
      </button>
      {open && (
        <ScannerOverlay
          onClose={() => setOpen(false)}
          onResult={(v) => {
            setOpen(false);
            onResult(v);
          }}
        />
      )}
    </>
  );
}

function ScannerOverlay({ onClose, onResult }: { onClose: () => void; onResult: (v: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const detector = new Detector!({ formats: ['code_128', 'code_39', 'ean_13', 'ean_8', 'qr_code', 'data_matrix', 'upc_a', 'itf'] });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (stopped) return;
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const tick = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(v);
            const hit = codes.find((c) => c.rawValue?.trim());
            if (hit) {
              navigator.vibrate?.(60);
              onResult(hit.rawValue.trim());
              return;
            }
          } catch {
            /* kare atlanır */
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        setErr('Kameraya erişilemedi. Tarayıcı izinlerini kontrol edin.');
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onResult]);
  return (
    <div className="fixed inset-0 z-[95] bg-black flex flex-col">
      <div className="flex items-center justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <span className="font-bold">Etiketteki barkodu / QR kodu çerçeveye alın</span>
        <button className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center" onClick={onClose} aria-label="Kapat">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="relative flex-1">
        <video ref={video} playsInline muted className="absolute inset-0 w-full h-full object-cover" />
        <div className="absolute inset-x-10 top-1/2 -translate-y-1/2 h-40 border-2 border-white/80 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
        {err && <div className="absolute inset-x-6 bottom-10 p-3 rounded-xl bg-rose-600 text-white text-sm font-semibold">{err}</div>}
      </div>
    </div>
  );
}
