import { useEffect, useRef } from 'react';
import {
  Chart,
  Filler,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
  type ChartConfiguration,
} from 'chart.js';
import type { ProfilePoint } from '../types';

Chart.register(LineController, LineElement, PointElement, LinearScale, Filler, Tooltip);

interface Props {
  profile: ProfilePoint[];
  /** Called with the hovered/tapped profile index, or null when the pointer leaves the chart. */
  onHover: (index: number | null) => void;
  title?: string;
}

export default function ElevationChart({ profile, onHover, title }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onHoverRef = useRef(onHover);
  onHoverRef.current = onHover;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || profile.length < 2) return;
    const data = profile.map((p) => ({ x: p[0], y: p[1] }));
    const eles = profile.map((p) => p[1]);
    const min = Math.min(...eles);
    const max = Math.max(...eles);
    const padding = Math.max(5, (max - min) * 0.15);
    const config: ChartConfiguration<'line', { x: number; y: number }[]> = {
      type: 'line',
      data: {
        datasets: [
          {
            data,
            borderColor: '#b45309',
            backgroundColor: 'rgba(250, 204, 21, 0.35)',
            fill: 'start',
            borderWidth: 2,
            pointRadius: 0,
            pointHoverRadius: 5,
            pointHoverBackgroundColor: '#0f172a',
            tension: 0.2,
          },
        ],
      },
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        parsing: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: {
            type: 'linear',
            min: 0,
            max: profile[profile.length - 1][0],
            title: { display: true, text: 'km', color: '#334155' },
            ticks: { color: '#334155', maxTicksLimit: 6 },
          },
          y: {
            type: 'linear',
            suggestedMin: min >= 0 ? Math.max(0, Math.floor(min - padding)) : Math.floor(min - padding),
            suggestedMax: Math.ceil(max + padding),
            title: { display: true, text: 'm', color: '#334155' },
            ticks: { color: '#334155', maxTicksLimit: 5 },
          },
        },
        plugins: {
          tooltip: {
            displayColors: false,
            callbacks: {
              title: (items) => `${Number(items[0]?.parsed.x ?? 0).toFixed(2)} km`,
              label: (item) => `${Math.round(Number(item.parsed.y))} m`,
            },
          },
        },
        onHover: (_event, elements) => {
          onHoverRef.current(elements.length > 0 ? elements[0].index : null);
        },
      },
    };
    const chart = new Chart(canvas, config);
    const leave = () => onHoverRef.current(null);
    canvas.addEventListener('mouseleave', leave);
    canvas.addEventListener('touchend', leave);
    return () => {
      canvas.removeEventListener('mouseleave', leave);
      canvas.removeEventListener('touchend', leave);
      chart.destroy();
      onHoverRef.current(null);
    };
  }, [profile]);

  if (profile.length < 2) return <p className="text-sm text-slate-600">No elevation data for this route.</p>;

  return (
    <div>
      {title && <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">{title}</p>}
      <div className="relative h-36 w-full">
        <canvas ref={canvasRef} aria-label="Elevation profile" role="img" />
      </div>
    </div>
  );
}
