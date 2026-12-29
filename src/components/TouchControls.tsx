import { useRef, useState } from 'react';

interface TouchControlsProps {
  onMove: (x: number, z: number) => void;
  onJump: (pressed: boolean) => void;
  onDive: (pressed: boolean) => void;
}

export function TouchControls({ onMove, onJump, onDive }: TouchControlsProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const activeIdRef = useRef<number | null>(null);

  const maxRadius = 42;

  const updateStick = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    setKnob({ x: dx, y: dy });
    onMove(dx / maxRadius, dy / maxRadius);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between p-5 pb-7 sm:hidden">
      {/* Matte charcoal directional pad base */}
      <div
        ref={baseRef}
        className="pointer-events-auto relative flex h-28 w-28 touch-none items-center justify-center rounded-sm border-2 border-[#efeadb]/70 bg-[#22272a]/70 shadow-[3px_3px_0_rgba(18,22,24,0.6)]"
        onPointerDown={(e) => {
          activeIdRef.current = e.pointerId;
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
          updateStick(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (activeIdRef.current !== e.pointerId) return;
          updateStick(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (activeIdRef.current !== e.pointerId) return;
          activeIdRef.current = null;
          setKnob({ x: 0, y: 0 });
          onMove(0, 0);
        }}
        onPointerCancel={() => {
          activeIdRef.current = null;
          setKnob({ x: 0, y: 0 });
          onMove(0, 0);
        }}
      >
        <div
          className="h-11 w-11 rounded-sm border-2 border-[#22272a] bg-[#efeadb] shadow-md"
          style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        />
      </div>

      {/* Physical Signage Arcade Action Keys */}
      <div className="pointer-events-auto flex items-end gap-3">
        <button
          type="button"
          className="sign-btn flex h-16 w-16 touch-none items-center justify-center rounded-sm bg-[#1f4d43] font-display text-sm font-extrabold uppercase tracking-wider text-[#efeadb]"
          onPointerDown={(e) => {
            e.preventDefault();
            onDive(true);
          }}
          onPointerUp={() => onDive(false)}
          onPointerLeave={() => onDive(false)}
          onPointerCancel={() => onDive(false)}
        >
          Terjang
        </button>
        <button
          type="button"
          className="sign-btn flex h-20 w-20 touch-none items-center justify-center rounded-sm bg-[#c73a2d] font-display text-base font-extrabold uppercase tracking-wider text-[#efeadb]"
          onPointerDown={(e) => {
            e.preventDefault();
            onJump(true);
          }}
          onPointerUp={() => onJump(false)}
          onPointerLeave={() => onJump(false)}
          onPointerCancel={() => onJump(false)}
        >
          Lompat
        </button>
      </div>
    </div>
  );
}
