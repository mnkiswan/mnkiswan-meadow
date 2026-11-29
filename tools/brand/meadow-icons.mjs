// Illustrated economy marks shared by both baked PNG sizes.
const ink = '#50342c';
const gold = '#e6ae59';
const cream = '#fff0cb';

function sticker(paths) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
    <g stroke="${ink}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${paths}</g>
  </svg>`;
}

export const meadowIcons = {
  hearts: sticker(`
    <path fill="#d97479" d="M64 109C52 98 17 78 15 51 12 25 42 13 61 36l3 4 4-4c20-22 49-10 46 15-2 25-34 46-50 58Z"/>
    <path fill="#e99593" stroke="none" d="M21 50c-1-19 21-27 35-10l8 9 9-9c14-15 32-9 35 7-1 18-23 30-44 45-18-11-40-24-43-42Z"/>
    <path fill="none" stroke="#ffe0c9" stroke-width="4" d="M30 47c2-7 9-9 15-6"/>
    <path fill="${cream}" stroke="none" d="M83 50c1 8 4 11 11 12-7 1-10 4-11 12-1-8-4-11-11-12 7-1 10-4 11-12Z"/>
  `),
  coins: sticker(`
    <circle cx="64" cy="67" r="48" fill="#c78443"/>
    <circle cx="64" cy="61" r="45" fill="${gold}"/>
    <circle cx="64" cy="61" r="35" fill="#f5cf80" stroke="#a66d3d" stroke-width="3"/>
    <path fill="#b97545" stroke="none" d="M64 83c-16-9-28-18-22-29 5-8 16-7 22 0 6-8 17-8 22 0 6 11-6 20-22 29Z"/>
    <path fill="none" stroke="${cream}" stroke-width="4" d="M33 38a37 37 0 0 1 19-11m39 55 4-6"/>
  `),
  acorns: sticker(`
    <path fill="#c8925c" d="M32 48c18-13 50-11 63 6 7 23-5 41-27 53l-6 8-6-9C35 94 24 77 32 48Z"/>
    <path fill="#e9b87a" stroke="none" d="M41 58c-3 16 3 27 15 35 12-4 23-15 27-35Z"/>
    <path fill="none" d="M64 39c-2-10 2-19 12-26"/>
    <path fill="#7e975e" d="M70 23c9-11 20-11 30-9-5 13-16 16-30 9Z"/>
    <path fill="#946446" d="M30 50c6-27 60-32 69 1l3 15c-20 8-58 8-78-1Z"/>
    <path fill="none" stroke="#daa773" stroke-width="3" d="m34 56 11 6 12-9 12 9 12-8 13 5"/>
  `),
  xp: sticker(`
    <path fill="${gold}" d="M63 12 77 43l35 4-25 25 7 34-31-17-31 17 6-34-24-25 35-4Z"/>
    <path fill="#f7d688" stroke="none" d="m63 25 11 26 26 1-19 18 4 23-22-12-22 12 4-23-18-18 25-2Z"/>
    <path fill="none" stroke="#9a6341" stroke-width="3" d="M53 65h1m17 0h1m-14 8q5 5 10 0"/>
    <path fill="none" stroke="${cream}" stroke-width="3" d="m48 51 6-1 5-9"/>
  `),
};
