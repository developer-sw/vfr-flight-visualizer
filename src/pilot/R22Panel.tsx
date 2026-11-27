const instruments = [
  { label: 'AIRSPEED', x: 69, y: 66, radius: 23, ticks: 28, arc: 'M-14 10A17 17 0 0 1 11-13', accent: '#627a53' },
  { label: 'ROTOR · ENG', x: 129, y: 64, radius: 24, ticks: 36, arc: 'M10-14A17 17 0 0 1 17-5', accent: '#778460' },
  { label: 'ALTITUDE', x: 190, y: 63, radius: 23, ticks: 32 },
  { label: 'MAN PRESS', x: 67, y: 117, radius: 21, ticks: 25, arc: 'M-14 6A15 15 0 0 1-6-13', accent: '#817653' },
  { label: 'VERT SPEED', x: 129, y: 117, radius: 22, ticks: 26 },
  { label: 'FUEL', x: 191, y: 116, radius: 19, ticks: 16, arc: 'M-10-8A13 13 0 0 1-2-13', accent: '#95625a' },
]

function Dial({ label, x, y, radius, ticks, arc, accent }: typeof instruments[number]) {
  return <g transform={'translate(' + x + ' ' + y + ')'}>
    <path d={'M-' + (radius + 4) + ' -13v26l7 8h' + (radius * 2 - 6) + 'l7-8v-26l-7-8h-' + (radius * 2 - 6) + 'Z'}
      fill="#121415" opacity=".86" />
    <circle r={radius + 1.4} fill="url(#r22-bezel)" stroke="#0c0e0f" strokeWidth="1.6" />
    <circle r={radius - 2} fill="url(#r22-dial-face)" stroke="#101415" strokeWidth="1.8" />
    <g fill="none">
      {Array.from({ length: ticks }, (_, index) => {
        const major = index % 4 === 0
        return <path key={index} d={'M0 ' + (-radius + 5) + 'v' + (major ? 3.5 : 1.7)}
          transform={'rotate(' + (index * 276 / (ticks - 1) - 138) + ')'}
          stroke={major ? '#dddcd4' : '#8a8d84'} strokeWidth={major ? 0.95 : 0.58} />
      })}
      {arc && <path d={arc} stroke={accent} strokeWidth="1.2" opacity=".78" />}
      {label === 'ROTOR · ENG' && <path d="M-10 2A10 10 0 1 1 10 2" stroke="#797d74" strokeDasharray="1 2" />}
    </g>
    <rect x="-10" y="-2.8" width="20" height="8" rx="1" fill="#1e2222" stroke="#69706a" strokeWidth=".6" />
    <text y="3.1" fill="#c5c6be" fontSize="5.8" textAnchor="middle" letterSpacing=".7">OFF</text>
    <text y="12.6" fill="#a9aaa1" fontSize="5.05" textAnchor="middle" letterSpacing=".23">{label}</text>
    <circle r={radius - 2.5} fill="url(#r22-dial-glass)" />
  </g>
}

export function R22Panel() {
  return <g data-instrument-panel="">
    <path d="M343 710C370 696 399 690 432 689L581 722L600 900H300Z"
      fill="url(#r22-console-side)" stroke="#111415" strokeWidth="2" />
    <path d="M345 724L550 714L561 890L336 900Z" fill="url(#r22-panel-surface)" stroke="#101213" strokeWidth="3" />
    <g transform="translate(290 600) matrix(1 -.029 .08 1 0 0)">
      <path d="M14 125L23 41Q26 20 51 18L212 17Q236 18 242 40L255 113Q260 134 235 149L37 158Z"
        fill="url(#r22-console-side)" stroke="#171819" strokeWidth="2.5" />
      <path d="M22 117L24 44Q26 24 51 24L207 24Q223 24 228 45L239 120
        Q240 145 217 150L43 151Q19 148 22 117Z"
        fill="url(#r22-panel-surface)" stroke="#121415" strokeWidth="3" />
      <path d="M22 97L19 42Q23 17 51 15L210 14Q233 15 241 43L237 69L226 41
        Q221 27 207 27L51 28Q35 29 31 45L29 103Z"
        fill="url(#r22-panel-lip)" stroke="#171a1b" strokeWidth="1.4" />
      <path d="M26 42Q31 23 51 22L208 21Q228 22 235 44"
        stroke="#9f9b90" strokeOpacity=".52" strokeWidth="1.5" fill="none" />
      <path d="M30 144Q35 149 49 150L213 148Q230 146 234 134" fill="none" stroke="#555653" strokeWidth="1.2" />
      <g fill="#202323" stroke="#77756a" strokeWidth=".7">
        {Array.from({ length: 6 }, (_, i) => <rect key={i} x={60 + i * 20} y="32" width="15" height="4" rx=".8" />)}
      </g>
      <g data-dials="" fontFamily="Arial,sans-serif">
        {instruments.map(dial => <Dial key={dial.label} {...dial} />)}
      </g>
      <path d="M32 41h3m-1.5-1.5v3m190 0h3m-1.5-1.5v3m-193 96h3m-1.5-1.5v3
        M222 137h3m-1.5-1.5v3"
        stroke="#9e9c90" strokeWidth=".85" opacity=".8" />
    </g>
    <g transform="translate(363 766) skewX(-4)">
      <path d="M-4-8L168-14L172 105L-3 117Z" fill="#242627" stroke="#0d1012" strokeWidth="2" />
      <rect width="160" height="22" rx="3" fill="#111516" stroke="#666661" strokeWidth="1" />
      <rect x="33" y="5" width="98" height="12" rx="1" fill="#242c2a" stroke="#3e4840" strokeWidth=".75" />
      <path d="M9 8v6m-3-3h6m135-3v6m-3-3h6" stroke="#737774" strokeWidth="1.5" />
      <path d="M9 38H150M11 63H149" stroke="#4e514f" strokeWidth="2" />
      <path d="M34 46v6m12-6v6m12-6v6m12-6v6m53-6v6m12-6v6" stroke="#98998e" strokeWidth="2.5" />
    </g>
  </g>
}
