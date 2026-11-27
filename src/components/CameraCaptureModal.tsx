import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, RefreshCw, SwitchCamera, X } from 'lucide-react';
import { Button } from './ui/Primitives';

interface CameraCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
  onFallbackNativeCamera: () => void;
}

export function CameraCaptureModal({
  open,
  onClose,
  onCapture,
  onFallbackNativeCamera,
}: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);
  const [starting, setStarting] = useState(false);
  const [ready, setReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setReady(false);
  }, []);

  const startCamera = useCallback(
    async (targetFacing: 'environment' | 'user') => {
      stopStream();
      setCameraError(null);
      setStarting(true);

      if (typeof window !== 'undefined' && !window.isSecureContext) {
        setStarting(false);
        setCameraError(
          'O acesso à câmera exige conexão segura (HTTPS). Você pode tentar a câmera nativa do aparelho abaixo.'
        );
        return;
      }

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setStarting(false);
        setCameraError(
          'Seu navegador não suporta visualização de câmera integrada. Use a câmera nativa do aparelho abaixo.'
        );
        return;
      }

      let active = true;

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: targetFacing },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            audio: false,
          });
        } catch (constraintErr) {
          const name = constraintErr instanceof Error ? constraintErr.name : '';
          if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          } else {
            throw constraintErr;
          }
        }

        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        setReady(true);

        if (navigator.mediaDevices.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
          const videoInputs = devices.filter((d) => d.kind === 'videoinput');
          setHasMultipleCameras(videoInputs.length > 1);
        }
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            'Permissão de câmera negada. Libere o acesso à câmera nas configurações do navegador ou use a câmera nativa abaixo.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError(
            'Nenhuma câmera foi detectada neste dispositivo. Use "Escolher arquivo" ou tente a câmera nativa abaixo.'
          );
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setCameraError(
            'A câmera já está em uso por outro aplicativo. Feche o outro app e tente novamente.'
          );
        } else {
          setCameraError(
            'Não foi possível iniciar a câmera neste navegador. Tente a câmera nativa do aparelho abaixo.'
          );
        }
      } finally {
        setStarting(false);
      }

      return () => {
        active = false;
      };
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      return;
    }

    let cancelled = false;
    startCamera(facingMode).then(() => {
      if (cancelled) stopStream();
    });

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facingMode, startCamera, stopStream]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        stopStream();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, stopStream]);

  if (!open) return null;

  async function handleTakePhoto() {
    const video = videoRef.current;
    if (!video || !ready || capturing) return;

    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) {
      setCameraError('A câmera ainda está carregando a imagem. Aguarde um instante e tente novamente.');
      return;
    }

    setCapturing(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Não foi possível capturar o quadro da câmera.');
      }
      ctx.drawImage(video, 0, 0, width, height);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.92)
      );
      if (!blob) {
        throw new Error('Falha ao gerar imagem da foto capturada.');
      }

      const file = new File([blob], `nota-fiscal-${Date.now()}.jpg`, {
        type: 'image/jpeg',
      });

      stopStream();
      onClose();
      onCapture(file);
    } catch (err) {
      setCameraError(
        err instanceof Error ? err.message : 'Erro ao capturar foto da câmera.'
      );
    } finally {
      setCapturing(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Capturar nota fiscal com a câmera"
    >
      <div className="w-full max-w-xl rounded-2xl bg-slate-900 text-white border border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold">Fotografar nota fiscal</h2>
            <p className="text-xs text-slate-400">
              Posicione o cupom inteiro dentro da área visível com boa iluminação
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            aria-label="Fechar câmera"
            className="h-8 w-8 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative bg-black aspect-[3/4] sm:aspect-video w-full flex items-center justify-center overflow-hidden">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${ready && !cameraError ? 'block' : 'hidden'}`}
          />

          {ready && !cameraError && (
            <div className="pointer-events-none absolute inset-4 rounded-xl border-2 border-dashed border-white/40" />
          )}

          {starting && !cameraError && (
            <div className="flex flex-col items-center gap-3 text-sm text-slate-300 p-6 text-center">
              <span className="h-7 w-7 rounded-full border-2 border-white border-t-transparent animate-spin" />
              <span>Solicitando acesso à câmera...</span>
            </div>
          )}

          {cameraError && (
            <div className="p-6 max-w-md text-center space-y-4">
              <div className="mx-auto h-11 w-11 rounded-full bg-amber-500/20 text-amber-300 flex items-center justify-center">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <p className="text-sm text-slate-200 leading-relaxed">{cameraError}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="bg-slate-800 border-slate-700 text-white hover:bg-slate-700"
                  onClick={() => startCamera(facingMode)}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Tentar novamente</span>
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    stopStream();
                    onClose();
                    onFallbackNativeCamera();
                  }}
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>Usar câmera nativa do aparelho</span>
                </Button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-4 bg-slate-900 border-t border-slate-800">
          <Button
            variant="ghost"
            size="sm"
            className="text-slate-300 hover:text-white hover:bg-slate-800"
            onClick={() => {
              stopStream();
              onClose();
            }}
          >
            Cancelar
          </Button>

          <div className="flex items-center gap-2">
            {hasMultipleCameras && ready && !cameraError && (
              <Button
                variant="outline"
                size="sm"
                className="bg-slate-800 border-slate-700 text-white hover:bg-slate-700"
                onClick={() =>
                  setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                }
              >
                <SwitchCamera className="h-4 w-4" />
                <span>Trocar câmera</span>
              </Button>
            )}

            <Button
              variant="secondary"
              size="lg"
              disabled={!ready || capturing || Boolean(cameraError)}
              onClick={handleTakePhoto}
            >
              <Camera className="h-4 w-4" />
              <span>{capturing ? 'Capturando...' : 'Tirar foto'}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
