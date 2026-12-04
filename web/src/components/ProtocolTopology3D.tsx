"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Globe, Cpu, ShieldCheck, Zap, ExternalLink } from "lucide-react";

interface ProtocolTopology3DProps {
  ensName: string;
  riskMode: string;
  volatilityThreshold: string;
  hookAddress: string;
  hederaTopicId: string;
  spikeActive: boolean;
  x402Count: number;
}

export default function ProtocolTopology3D({
  ensName,
  riskMode,
  volatilityThreshold,
  hookAddress,
  hederaTopicId,
  spikeActive,
  x402Count,
}: ProtocolTopology3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tilt, setTilt] = useState({ rotateX: 4, rotateY: 0 });
  const [activePulse, setActivePulse] = useState<number>(0);

  // Subtle hardware-accelerated 60fps ambient particle mesh on pitch-black canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const particles = Array.from({ length: 42 }, (_, i) => ({
      x: (i * 73) % 1000,
      y: (i * 41) % 300,
      vx: ((i % 5) - 2) * 0.14 + 0.08,
      vy: ((i % 3) - 1) * 0.1,
      r: (i % 3) * 0.6 + 1,
    }));

    const render = () => {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      ctx.clearRect(0, 0, w, h);

      // Perspective grid floor lines
      ctx.strokeStyle = spikeActive
        ? "rgba(244, 33, 46, 0.09)"
        : "rgba(29, 155, 240, 0.08)";
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 48) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += 36) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // Moving nodes & subtle links
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x = (p.x + p.vx + w) % w;
        p.y = (p.y + p.vy + h) % h;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = spikeActive
          ? "rgba(244, 33, 46, 0.45)"
          : "rgba(29, 155, 240, 0.45)";
        ctx.fill();

        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j];
          const dx = p.x - q.x;
          const dy = p.y - q.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 95) {
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = spikeActive
              ? `rgba(244, 33, 46, ${(1 - dist / 95) * 0.16})`
              : `rgba(6, 182, 212, ${(1 - dist / 95) * 0.16})`;
            ctx.stroke();
          }
        }
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
    };
  }, [spikeActive]);

  useEffect(() => {
    const t = setInterval(() => {
      setActivePulse((p) => (p + 1) % 3);
    }, 1800);
    return () => clearInterval(t);
  }, []);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rotateX: Number((-ny * 7 + 3).toFixed(2)),
      rotateY: Number((nx * 9).toFixed(2)),
    });
  };

  const handleMouseLeave = () => setTilt({ rotateX: 4, rotateY: 0 });

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{ perspective: "1100px" }}
      className="relative overflow-hidden rounded-2xl border border-[#1E2536] bg-[#000000] p-4 sm:p-5"
    >
      {/* 60fps Spatial Canvas Backdrop */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-90"
      />

      {/* Top Spatial Header */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-2 w-2 rounded-full bg-[#1D9BF0] shadow-[0_0_10px_#1D9BF0]" />
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            3D Cross-Chain Agentic Topology &middot; Live Telemetry Mesh
          </span>
        </div>

        <span
          className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
            spikeActive
              ? "border-[#F4212E]/50 bg-[#F4212E]/15 text-[#F4212E]"
              : "border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]"
          }`}
        >
          {spikeActive ? "CIRCUIT BREAKER ENGAGED" : "AUTONOMOUS GUARD LOOP ACTIVE"}
        </span>
      </div>

      {/* 3D Tilted Spatial Plane */}
      <motion.div
        animate={{
          rotateX: tilt.rotateX,
          rotateY: tilt.rotateY,
        }}
        transition={{ type: "spring", stiffness: 180, damping: 22 }}
        style={{ transformStyle: "preserve-3d" }}
        className="relative z-10 mt-4 grid grid-cols-1 items-center gap-3 md:grid-cols-11"
      >
        {/* NODE 1: ENS POLICY (SEPOLIA) */}
        <div
          className={`rounded-xl border p-3.5 backdrop-blur-md transition md:col-span-3 ${
            activePulse === 0
              ? "border-[#1D9BF0] bg-[#0A0D14]/95 shadow-[0_0_24px_rgba(29,155,240,0.22)]"
              : "border-[#1E2536] bg-[#0A0D14]/85"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase text-[#38BDF8]">
              <Globe className="h-3.5 w-3.5" />
              Sepolia ENS
            </span>
            <a
              href={`https://sepolia.app.ens.domains/${ensName}`}
              target="_blank"
              rel="noreferrer"
              className="text-[#94A3B8] hover:text-white"
            >
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <p className="mt-1.5 truncate font-mono text-sm font-bold text-white">{ensName}</p>
          <p className="mt-1 font-mono text-[11px] text-[#94A3B8]">
            vol &le; {volatilityThreshold} bps &middot;{" "}
            <span className="text-[#10B981]">{spikeActive ? "lockdown" : riskMode}</span>
          </p>
        </div>

        {/* CONNECTOR 1 -> 2 */}
        <div className="hidden items-center justify-center md:col-span-1 md:flex">
          <div className="relative h-[2px] w-full bg-[#1E2536]">
            <motion.div
              animate={{ x: ["-10%", "110%"] }}
              transition={{ duration: 1.5, repeat: Infinity, ease: "linear" }}
              className="absolute -top-[3px] h-2 w-2 rounded-full bg-[#1D9BF0] shadow-[0_0_8px_#1D9BF0]"
            />
          </div>
        </div>

        {/* NODE 2: AEGIS BRAIN + X402 + HCS (HEDERA) */}
        <div
          className={`rounded-xl border p-3.5 backdrop-blur-md transition md:col-span-3 ${
            activePulse === 1
              ? "border-[#06B6D4] bg-[#0A0D14]/95 shadow-[0_0_26px_rgba(6,182,212,0.24)]"
              : "border-[#1E2536] bg-[#0A0D14]/85"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase text-[#06B6D4]">
              <Cpu className="h-3.5 w-3.5" />
              Hedera + Groq Brain
            </span>
            <a
              href={`https://hashscan.io/testnet/topic/${hederaTopicId}`}
              target="_blank"
              rel="noreferrer"
              className="text-[#94A3B8] hover:text-white"
            >
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <p className="mt-1.5 font-mono text-sm font-bold text-white">A2A + x402 Oracle</p>
          <p className="mt-1 font-mono text-[11px] text-[#94A3B8]">
            HCS {hederaTopicId} &middot; <span className="text-[#10B981]">{x402Count} settled</span>
          </p>
        </div>

        {/* CONNECTOR 2 -> 3 */}
        <div className="hidden items-center justify-center md:col-span-1 md:flex">
          <div className="relative h-[2px] w-full bg-[#1E2536]">
            <motion.div
              animate={{ x: ["-10%", "110%"] }}
              transition={{ duration: 1.5, repeat: Infinity, ease: "linear", delay: 0.75 }}
              className={`absolute -top-[3px] h-2 w-2 rounded-full ${
                spikeActive
                  ? "bg-[#F4212E] shadow-[0_0_8px_#F4212E]"
                  : "bg-[#10B981] shadow-[0_0_8px_#10B981]"
              }`}
            />
          </div>
        </div>

        {/* NODE 3: UNISWAP V4 GUARD HOOK (BASE SEPOLIA) */}
        <div
          className={`rounded-xl border p-3.5 backdrop-blur-md transition md:col-span-3 ${
            spikeActive
              ? "border-[#F4212E] bg-[#140A0E]/95 shadow-[0_0_26px_rgba(244,33,46,0.28)]"
              : activePulse === 2
              ? "border-[#10B981] bg-[#0A0D14]/95 shadow-[0_0_24px_rgba(16,185,129,0.22)]"
              : "border-[#1E2536] bg-[#0A0D14]/85"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase text-[#10B981]">
              {spikeActive ? (
                <Zap className="h-3.5 w-3.5 text-[#F4212E]" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              Base Sepolia v4 Hook
            </span>
            <a
              href={`https://sepolia.basescan.org/address/${hookAddress}`}
              target="_blank"
              rel="noreferrer"
              className="text-[#94A3B8] hover:text-white"
            >
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <p className="mt-1.5 font-mono text-sm font-bold text-white">
            {hookAddress.slice(0, 8)}...{hookAddress.slice(-5)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#94A3B8]">
            {spikeActive ? (
              <span className="font-bold text-[#F4212E]">BREAKER BLOCKING SWAPS</span>
            ) : (
              <span>Fee 0.30% &rarr; 5.00% Guard</span>
            )}
          </p>
        </div>
      </motion.div>
    </div>
  );
}
