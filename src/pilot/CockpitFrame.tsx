import { memo } from 'react'

/** Original lightweight canopy. The open center preserves the map and ground sightline. */
export const CockpitFrame = memo(function CockpitFrame() {
  return <svg className="cockpit-frame" viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="canopy-metal" x2="0" y2="1">
        <stop stopColor="#2b3a45" /><stop offset=".25" stopColor="#111d26" /><stop offset="1" stopColor="#060e16" />
      </linearGradient>
      <linearGradient id="canopy-sill" x2="0" y2="1">
        <stop stopColor="#263744" /><stop offset=".7" stopColor="#09131d" />
      </linearGradient>
    </defs>
    <path d="M0 0H1600V145L1522 124 1392 83 1130 63 800 56 470 63 208 83 78 124 0 145Z" fill="url(#canopy-metal)" />
    <path d="M0 103L68 113 103 151 124 277 162 519 194 695 232 795 175 813 142 719 106 535 67 299 36 177 0 169Z
      M1600 103L1532 113 1497 151 1476 277 1438 519 1406 695 1368 795 1425 813 1458 719 1494 535 1533 299 1564 177 1600 169Z"
      fill="url(#canopy-metal)" />
    <path d="M0 755L161 749 278 797 486 844 645 851H955L1114 844 1322 797 1439 749 1600 755V900H0Z" fill="url(#canopy-sill)" />
    <g fill="none" stroke="#738796" strokeOpacity=".46" strokeWidth="2">
      <path d="M0 143L78 122 208 81 470 61 800 54 1130 61 1392 81 1522 122 1600 143" />
      <path d="M83 139L121 281 160 523 193 694 226 792M1517 139L1479 281 1440 523 1407 694 1374 792" />
      <path d="M0 759L160 754 276 802 484 849 645 856H955L1116 849 1324 802 1440 754 1600 759" />
    </g>
  </svg>
})
