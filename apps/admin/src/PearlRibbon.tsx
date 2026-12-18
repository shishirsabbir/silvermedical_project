import { useEffect, useRef } from 'react';

type Ribbon = {
  centre: (x: number) => number;
  breadth: (x: number) => number;
  face: string[];
  reverse: string[];
  opacity: number;
};

const turn = Math.PI * 2;

// A signed breadth lets each strip turn over once, revealing its darker back.
const ribbons: Ribbon[] = [
  {
    centre: x => .48 + .21 * Math.sin(turn * (.87 * x + .12)),
    breadth: x => .25 + .10 * Math.sin(turn * (.76 * x + .2)),
    face: ['#eff8ed', '#dfeee1', '#bbd6ca', '#91b9aa', '#c4dcc8', '#f8f9e9'],
    reverse: [],
    opacity: .72,
  },
  {
    centre: x => .61 + .24 * Math.sin(turn * (.99 * x - .07)),
    breadth: x => .30 * Math.cos(turn * (.80 * x - .10)),
    face: ['#f9fcef', '#eaf2dc', '#accfc0', '#74a698', '#a9cdba', '#eff9e9'],
    reverse: ['#eef7e6', '#c3d9c6', '#86ae97', '#aac5a7', '#d9e3bd', '#ffffeb'],
    opacity: .92,
  },
  {
    centre: x => .71 + .24 * Math.sin(turn * (1.05 * x - .08)),
    breadth: x => .22 * Math.cos(turn * (.73 * x - .41)) + .045,
    face: ['#fdfff2', '#cde5d8', '#a0c9b7', '#77ac9c', '#a1cdbc', '#e7f7e5'],
    reverse: ['#f1f7e9', '#d2e4d8', '#a7c3b9', '#76a697', '#b5d2be', '#f5fbed'],
    opacity: .96,
  },
];

function paintRibbon(canvas: HTMLCanvasElement) {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  function edge(ribbon: Ribbon, across: number) {
    const path = new Path2D();
    for (let i = 0; i <= 180; i++) {
      const x = i / 180;
      const y = (ribbon.centre(x) + across * ribbon.breadth(x)) * h;
      if (i === 0) path.moveTo(0, y);
      else path.lineTo(x * w, y);
    }
    return path;
  }

  for (const ribbon of ribbons) {
    ctx.globalAlpha = ribbon.opacity;
    for (let column = 0; column < w; column++) {
      const x = (column + .5) / w;
      const centre = ribbon.centre(x);
      const breadth = ribbon.breadth(x);
      const top = (centre - Math.abs(breadth)) * h;
      const bottom = (centre + Math.abs(breadth)) * h;
      if (bottom - top < 1) continue;
      const colors = breadth >= 0 ? ribbon.face : ribbon.reverse;
      const light = ctx.createLinearGradient(0, top, 0, bottom);
      const ridge = .3 + .14 * Math.sin(turn * (x * .87 - .15));
      const stops = [0, ridge * .4, ridge, ridge + (1 - ridge) * .40, .91, 1];
      colors.forEach((color, i) => light.addColorStop(stops[i], color));
      ctx.fillStyle = light;
      ctx.fillRect(column, top, 1, bottom - top);
    }

    ctx.globalAlpha = 1;
    ctx.lineWidth = .85 * dpr;
    ctx.strokeStyle = 'rgba(255, 255, 243, .72)';
    ctx.stroke(edge(ribbon, -1));
    ctx.lineWidth = .55 * dpr;
    ctx.strokeStyle = 'rgba(53, 108, 86, .20)';
    ctx.stroke(edge(ribbon, 1));
  }

  // Fade the material itself so the underlying masthead remains continuous.
  ctx.globalCompositeOperation = 'destination-in';
  const fade = ctx.createLinearGradient(0, 0, w, 0);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(.22, 'rgba(0,0,0,.025)');
  fade.addColorStop(.43, 'rgba(0,0,0,.32)');
  fade.addColorStop(.67, 'rgba(0,0,0,.91)');
  fade.addColorStop(1, '#000');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);
}

export function PearlRibbon() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const render = () => paintRibbon(canvas);
    render();
    const observer = new ResizeObserver(render);
    observer.observe(canvas);
    window.addEventListener('resize', render);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', render);
    };
  }, []);
  return (
    <canvas ref={ref} aria-hidden="true" style={{
      position: 'absolute', inset: 0, width: '100%', height: '100%',
      display: 'block', pointerEvents: 'none', borderRadius: 'inherit',
    }} />
  );
}
