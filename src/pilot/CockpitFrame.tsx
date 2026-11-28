import { memo } from 'react'
import { cabin } from './cockpitGeometry'
import { R22Panel } from './R22Panel'

/** Original right-seat illustration with a clear forward window. */
export const CockpitFrame = memo(function CockpitFrame() {
  return <svg className="cockpit-frame" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax meet"
    aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="r22-roof-fabric" x2=".19" y2="1">
        <stop stopColor="#564e45" /><stop offset=".38" stopColor="#6b6154" />
        <stop offset=".75" stopColor="#423d37" /><stop offset="1" stopColor="#222424" />
      </linearGradient>
      <linearGradient id="r22-arch" x2=".08" y2="1">
        <stop stopColor="#736e62" /><stop offset=".26" stopColor="#554f47" />
        <stop offset=".63" stopColor="#393b38" /><stop offset="1" stopColor="#1e2222" />
      </linearGradient>
      <linearGradient id="r22-dashboard" x2=".22" y2="1">
        <stop stopColor="#4f5150" /><stop offset=".27" stopColor="#303432" />
        <stop offset=".76" stopColor="#1d2221" /><stop offset="1" stopColor="#17191a" />
      </linearGradient>
      <linearGradient id="r22-console-side" x2="1" y2=".14">
        <stop stopColor="#4a4b45" /><stop offset=".54" stopColor="#222626" /><stop offset="1" stopColor="#16191a" />
      </linearGradient>
      <linearGradient id="r22-panel-lip" x2="0" y2="1">
        <stop stopColor="#52524c" /><stop offset=".15" stopColor="#3c3b35" />
        <stop offset=".45" stopColor="#282a29" /><stop offset="1" stopColor="#171a1a" />
      </linearGradient>
      <linearGradient id="r22-panel-surface" x2=".23" y2="1">
        <stop stopColor="#232525" /><stop offset=".6" stopColor="#303231" /><stop offset="1" stopColor="#222727" />
      </linearGradient>
      <linearGradient id="r22-bezel" x2=".28" y2="1">
        <stop stopColor="#76766e" /><stop offset=".29" stopColor="#3a3e3b" />
        <stop offset=".72" stopColor="#141718" /><stop offset="1" stopColor="#585953" />
      </linearGradient>
      <radialGradient id="r22-dial-face" cx=".45" cy=".54" r=".55">
        <stop stopColor="#262b29" /><stop offset=".73" stopColor="#1a1c1c" /><stop offset="1" stopColor="#101213" />
      </radialGradient>
      <linearGradient id="r22-dial-glass" x2=".4" y2="1">
        <stop stopColor="#b2b3a9" stopOpacity=".2" />
        <stop offset=".33" stopColor="#d2d1c4" stopOpacity=".055" />
        <stop offset=".48" stopColor="#c1c1b5" stopOpacity="0" />
        <stop offset=".85" stopColor="#101311" stopOpacity="0" />
        <stop offset="1" stopColor="#101311" stopOpacity=".45" />
      </linearGradient>
    </defs>

    {/* Continue the shell outside the design rectangle on tall and ultrawide canvases. */}
    <path d="M-10000 -10000H11600V0H-10000Z" fill="#564e45" />
    <path d="M-10000 746H0V920H-10000ZM1600 715H11600V920H1600Z" fill="#303432" />
    <path d={cabin.column} fill="none" stroke="#1b1e1e" strokeWidth="10" />
    <path d={cabin.column} fill="none" stroke="#57564f" strokeWidth="4" />
    <path d={cabin.roof} fill="url(#r22-roof-fabric)" stroke="#2b2b27" strokeWidth="3" />
    <path d={cabin.rim} fill="none" stroke="#202322" strokeWidth="26" />
    <path d={cabin.rim} fill="none" stroke="url(#r22-arch)" strokeWidth="20" />
    <path d={cabin.sill} fill="url(#r22-dashboard)" />
    <path d={cabin.sillLip} fill="none" stroke="#232625" strokeWidth="6" />
    <path d={cabin.sillLip} fill="none" stroke="#80796b" strokeOpacity=".48" strokeWidth="1.5" />

    <R22Panel transform={cabin.panelTransform} />
  </svg>
})
