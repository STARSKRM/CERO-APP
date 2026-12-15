import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Send, Tv, Upload, X } from 'lucide-react';
import {
  DetentButton,
  DirectionalSlideView,
  FeedbackInput,
  MagneticButton,
  SlidingGlassTabs,
  useKeepMountedPresence,
} from './ui/MotionPrimitives';

interface CameraModalProps {
  open: boolean;
  initialMode: 'camera' | 'tv';
  onClose: () => void;
  onSendImage: (payload: {
    imageBase64: string;
    imageMimeType: string;
    previewUrl: string;
    caption: string;
    contextMode: 'camera' | 'tv';
  }) => void;
}

export const CameraModal: React.FC<CameraModalProps> = ({
  open,
  initialMode,
  onClose,
  onSendImage,
}) => {
  const { mounted, visible } = useKeepMountedPresence(open, 220);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<'camera' | 'tv'>(initialMode);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captured, setCaptured] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
  } | null>(null);
  const [caption, setCaption] = useState('');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (!open || captured) return;
    let active = true;

    const startCamera = async () => {
      setCameraError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch {
        if (active) {
          setCameraError('camera unavailable here — upload a photo or tv frame instead.');
        }
      }
    };

    startCamera();

    return () => {
      active = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [open, facingMode, captured]);

  if (!mounted) return null;

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  const handleClose = () => {
    stopStream();
    setCaptured(null);
    setCaption('');
    onClose();
  };

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64 = dataUrl.split(',')[1] || '';
    stopStream();
    setCaptured({ base64, mimeType: 'image/jpeg', previewUrl: dataUrl });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const [meta, base64] = dataUrl.split(',');
      const mimeMatch = meta?.match(/data:([^;]+);/);
      stopStream();
      setCaptured({
        base64: base64 || '',
        mimeType: mimeMatch?.[1] || file.type || 'image/jpeg',
        previewUrl: dataUrl,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!captured) return;
    onSendImage({
      imageBase64: captured.base64,
      imageMimeType: captured.mimeType,
      previewUrl: captured.previewUrl,
      caption: caption.trim(),
      contextMode: mode,
    });
    setCaptured(null);
    setCaption('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      style={{
        backgroundColor: 'var(--scrim-backdrop)',
        opacity: visible ? 1 : 0,
        transition: 'opacity var(--dur-base) var(--ease-spatial)',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Show Cero something"
    >
      <div
        className="cero-surface-modal w-full max-w-lg squircle-outer overflow-hidden"
        style={{
          transform: visible ? 'scale(1) translate3d(0, 0, 0)' : 'scale(0.96) translate3d(0, 8px, 0)',
          transition: 'transform var(--dur-base) var(--ease-spatial)',
        }}
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-3">
          <SlidingGlassTabs
            value={mode}
            onChange={setMode}
            tabs={[
              { id: 'camera', label: 'show object', icon: <Camera className="w-3.5 h-3.5" /> },
              { id: 'tv', label: 'watching tv', icon: <Tv className="w-3.5 h-3.5" /> },
            ]}
          />
          <DetentButton
            type="button"
            onClick={handleClose}
            aria-label="Close camera"
            className="p-1.5 squircle-inner"
            style={{ color: 'var(--fg-secondary)' }}
          >
            <X className="w-4 h-4" />
          </DetentButton>
        </div>

        <div className="px-5 pb-5 space-y-4">
          <DirectionalSlideView index={mode === 'camera' ? 0 : 1}>
            <div
              className="relative aspect-[4/3] w-full overflow-hidden squircle-mid flex items-center justify-center"
              style={{
                backgroundColor: 'var(--bg-well)',
                border: '1px solid var(--border-seam)',
              }}
            >
              {captured ? (
                <img
                  src={captured.previewUrl}
                  alt="Captured view for Cero"
                  className="h-full w-full object-contain"
                />
              ) : cameraError ? (
                <div className="p-6 text-center space-y-3">
                  <p className="text-sm" style={{ color: 'var(--fg-secondary)' }}>
                    {cameraError}
                  </p>
                  <MagneticButton
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 squircle-inner text-sm font-medium lowercase"
                    style={{
                      backgroundColor: 'var(--fg-primary)',
                      color: 'var(--bg-canvas)',
                    }}
                  >
                    <Upload className="w-4 h-4" />
                    choose photo
                  </MagneticButton>
                </div>
              ) : (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />
              )}
            </div>
          </DirectionalSlideView>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />

          {captured ? (
            <form onSubmit={handleSend} className="space-y-3">
              <FeedbackInput
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                valid={caption.trim().length > 0}
                placeholder={
                  mode === 'tv'
                    ? 'optional: name the show or actor...'
                    : 'optional: tell cero what you are showing...'
                }
              />
              <div className="flex items-center justify-between gap-2">
                <DetentButton
                  type="button"
                  onClick={() => setCaptured(null)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 squircle-inner text-xs font-medium lowercase"
                  style={{
                    border: '1px solid var(--border-seam)',
                    color: 'var(--fg-secondary)',
                  }}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  retake
                </DetentButton>
                <MagneticButton
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2 squircle-inner text-sm font-medium lowercase"
                  style={{
                    backgroundColor: 'var(--fg-primary)',
                    color: 'var(--bg-canvas)',
                  }}
                >
                  <Send className="w-3.5 h-3.5" />
                  show cero
                </MagneticButton>
              </div>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <DetentButton
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 squircle-inner text-xs font-medium lowercase"
                style={{
                  border: '1px solid var(--border-seam)',
                  color: 'var(--fg-secondary)',
                }}
              >
                <Upload className="w-3.5 h-3.5" />
                upload photo
              </DetentButton>
              {!cameraError && (
                <div className="flex items-center gap-2">
                  <DetentButton
                    type="button"
                    onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                    className="px-3 py-2 squircle-inner text-xs font-medium lowercase"
                    style={{
                      border: '1px solid var(--border-seam)',
                      color: 'var(--fg-secondary)',
                    }}
                  >
                    flip
                  </DetentButton>
                  <MagneticButton
                    type="button"
                    onClick={handleSnap}
                    className="inline-flex items-center gap-2 px-5 py-2 squircle-inner text-sm font-medium lowercase"
                    style={{
                      backgroundColor: 'var(--fg-primary)',
                      color: 'var(--bg-canvas)',
                    }}
                  >
                    <Camera className="w-4 h-4" />
                    capture
                  </MagneticButton>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
